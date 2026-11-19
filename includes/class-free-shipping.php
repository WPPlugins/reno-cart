<?php
/**
 * Free shipping goal and progress, read from WooCommerce's own shipping
 * settings.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart;

defined( 'ABSPATH' ) || exit;

/**
 * How far the current cart is from free shipping.
 *
 * ShapedCart keeps no goal of its own. The goal is the "Minimum order
 * amount" of an enabled Free shipping method in the shipper's zone, and the
 * cart total is measured the way that method measures it, so the bar never
 * promises free shipping at a different amount than checkout grants it.
 * Shared by the drawer render, the Store API cart extension drawer.js
 * renders from, and the admin screen's goal note.
 */
final class Free_Shipping {

	/**
	 * Free shipping "requires" values that involve a minimum order amount.
	 * 'both' also needs a free-shipping coupon; see is_goal_method().
	 */
	const AMOUNT_REQUIREMENTS = array( 'min_amount', 'either', 'both' );

	/**
	 * Progress toward free shipping for the current cart, or null when the
	 * bar has nothing true to say: the cart is empty or needs no shipping,
	 * or the shopper's zone has no Free shipping method with a minimum
	 * order amount.
	 *
	 * @return array{threshold: float, total: float, remaining: float, percent: float, reached: bool}|null
	 */
	public static function progress() {
		if ( ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() || ! WC()->cart->needs_shipping() ) {
			return null;
		}

		$packages = WC()->cart->get_shipping_packages();
		if ( empty( $packages ) ) {
			return null;
		}

		// Stores that split the cart into several packages (multi-vendor)
		// are rare; the first package decides the shopper's zone.
		$package = reset( $packages );
		$zone    = \WC_Shipping_Zones::get_zone_matching_package( $package );
		$methods = $zone->get_shipping_methods( true );
		$method  = self::lowest_goal_method( $methods );

		if ( ! $method ) {
			return null;
		}

		$threshold = (float) $method->min_amount;
		$total     = self::qualifying_total( $method );
		$remaining = max( 0.0, round( $threshold - $total, wc_get_price_decimals() ) );
		$reached   = self::any_free_shipping_available( $methods, $package );

		if ( ! $reached && $remaining <= 0 ) {
			// The amount is met but something else (a filter, a missing
			// coupon) still withholds free shipping. Neither message is true.
			return null;
		}

		return array(
			'threshold' => $threshold,
			'total'     => $total,
			'remaining' => $reached ? 0.0 : $remaining,
			'percent'   => $reached ? 100.0 : round( min( 100, max( 0, $total / $threshold * 100 ) ), 2 ),
			'reached'   => $reached,
		);
	}

	/**
	 * Every distinct goal configured across shipping zones, for the admin
	 * screen's note. Rest of the world (zone 0) comes last, as in
	 * WooCommerce's own zone list.
	 *
	 * @return array<int, array{zone: string, amount: string}> Amounts as plain text, e.g. "$75.00".
	 */
	public static function configured_goals() {
		$zones = array();
		foreach ( \WC_Shipping_Zones::get_zones() as $zone_data ) {
			$zones[] = new \WC_Shipping_Zone( (int) $zone_data['id'] );
		}
		$zones[] = new \WC_Shipping_Zone( 0 );

		$goals = array();
		foreach ( $zones as $zone ) {
			$method = self::lowest_goal_method( $zone->get_shipping_methods( true ), false );
			if ( ! $method ) {
				continue;
			}
			$amount  = html_entity_decode( wp_strip_all_tags( wc_price( (float) $method->min_amount ) ), ENT_QUOTES, 'UTF-8' );
			$goals[] = array(
				'zone'   => $zone->get_zone_name(),
				// Some currency symbols carry a trailing no-break space (BDT
				// is "&#2547;&nbsp;"), which would sit before the note's comma.
				'amount' => (string) preg_replace( '/^[\s\x{00A0}]+|[\s\x{00A0}]+$/u', '', $amount ),
			);
		}

		return $goals;
	}

	/**
	 * An amount in the store currency's minor units, the way the Store API
	 * reports money (e.g. 12.5 → 1250 for a two-decimal currency).
	 *
	 * @param float $amount Amount in major units.
	 * @return int
	 */
	public static function to_minor_units( $amount ) {
		return (int) round( (float) $amount * pow( 10, wc_get_price_decimals() ) );
	}

	/**
	 * The Free shipping method with the lowest minimum order amount among a
	 * zone's enabled methods.
	 *
	 * @param \WC_Shipping_Method[] $methods  A zone's enabled shipping methods.
	 * @param bool                  $for_cart Whether a 'both' method counts
	 *                                        only while the cart holds a
	 *                                        free-shipping coupon.
	 * @return \WC_Shipping_Free_Shipping|null
	 */
	private static function lowest_goal_method( array $methods, $for_cart = true ) {
		$lowest = null;

		foreach ( $methods as $method ) {
			if ( ! self::is_goal_method( $method, $for_cart ) ) {
				continue;
			}
			if ( null === $lowest || (float) $method->min_amount < (float) $lowest->min_amount ) {
				$lowest = $method;
			}
		}

		return $lowest;
	}

	/**
	 * Whether the package already gets free shipping from any Free shipping
	 * method in the zone — not only the goal method. A coupon-only method
	 * unlocked by a coupon, or an "either" method with a higher amount but a
	 * coupon applied, makes shipping free while the goal method's own amount
	 * is still out of reach; the bar must then say so, not "Spend X more".
	 * Asking each method keeps WooCommerce's own rules and any third-party
	 * filter on them in step.
	 *
	 * @param \WC_Shipping_Method[] $methods A zone's enabled shipping methods.
	 * @param array                 $package Shipping package.
	 * @return bool
	 */
	private static function any_free_shipping_available( array $methods, array $package ) {
		foreach ( $methods as $method ) {
			if ( $method instanceof \WC_Shipping_Free_Shipping && $method->is_available( $package ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Whether a shipping method is a Free shipping method with a minimum
	 * order amount the bar can count toward.
	 *
	 * A 'both' method also needs a free-shipping coupon. Without one in the
	 * cart, reaching the amount alone unlocks nothing, so for a cart it only
	 * counts once that coupon is applied.
	 *
	 * @param \WC_Shipping_Method $method   Shipping method.
	 * @param bool                $for_cart See lowest_goal_method().
	 * @return bool
	 */
	private static function is_goal_method( $method, $for_cart ) {
		if ( ! $method instanceof \WC_Shipping_Free_Shipping || (float) $method->min_amount <= 0 ) {
			return false;
		}

		if ( ! in_array( $method->requires, self::AMOUNT_REQUIREMENTS, true ) ) {
			return false;
		}

		return ! $for_cart || 'both' !== $method->requires || self::cart_has_free_shipping_coupon();
	}

	/**
	 * Whether a valid coupon granting free shipping is applied to the cart.
	 * Same test as WC_Shipping_Free_Shipping::is_available().
	 *
	 * @return bool
	 */
	private static function cart_has_free_shipping_coupon() {
		foreach ( WC()->cart->get_coupons() as $coupon ) {
			if ( $coupon->is_valid() && $coupon->get_free_shipping() ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The cart total a Free shipping method compares with its minimum order
	 * amount. Mirrors WC_Shipping_Free_Shipping::is_available(): the
	 * displayed subtotal, less discounts unless the method is set to apply
	 * the minimum before coupon discounts.
	 *
	 * @param \WC_Shipping_Free_Shipping $method Free shipping method.
	 * @return float
	 */
	private static function qualifying_total( $method ) {
		$cart  = WC()->cart;
		$total = (float) $cart->get_displayed_subtotal();

		if ( 'no' === $method->ignore_discounts ) {
			$total -= (float) $cart->get_discount_total();
			if ( $cart->display_prices_including_tax() ) {
				$total -= (float) $cart->get_discount_tax();
			}
		}

		return round( $total, wc_get_price_decimals() );
	}
}
