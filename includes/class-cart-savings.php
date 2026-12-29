<?php
/**
 * What the shopper saves on the cart, for the Total row's "You save" text.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart;

defined( 'ABSPATH' ) || exit;

/**
 * Sale-price savings plus coupon discounts, in the cart's tax display.
 *
 * Shared by the drawer render and the Store API cart extension drawer.js
 * renders from, so the amount is worked out in one place only.
 */
final class Cart_Savings {

	/**
	 * The current cart's savings: each line's regular price minus the price
	 * the drawer shows for it (never below 0), plus the coupon discounts.
	 *
	 * Both prices of a line go through the same WooCommerce function the
	 * drawer's line price uses (WC_Cart::get_product_subtotal()), rounded as
	 * shown, so a line that isn't on sale gives exactly 0 and the lines add
	 * up to the prices the drawer shows. The price is the cart's own, so a
	 * pricing plugin that lowers it counts; an add-on that raises it above
	 * the regular price doesn't lower the total. A line without a regular
	 * price counts 0. Negative fees don't count.
	 *
	 * @return float Amount in the store currency, rounded to its decimals.
	 */
	public static function amount() {
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return 0.0;
		}

		$cart     = WC()->cart;
		$with_tax = $cart->display_prices_including_tax();
		$decimals = wc_get_price_decimals();
		$savings  = 0.0;

		foreach ( $cart->get_cart() as $cart_item ) {
			$product = isset( $cart_item['data'] ) ? $cart_item['data'] : null;
			if ( ! $product instanceof \WC_Product || '' === $product->get_regular_price() ) {
				continue;
			}

			$quantity = (int) $cart_item['quantity'];
			$regular  = round( self::line_price( $product, $product->get_regular_price(), $quantity, $with_tax ), $decimals );
			$current  = round( self::line_price( $product, $product->get_price(), $quantity, $with_tax ), $decimals );
			$savings += max( 0.0, $regular - $current );
		}

		$savings += (float) $cart->get_discount_total();
		if ( $with_tax ) {
			$savings += (float) $cart->get_discount_tax();
		}

		return round( $savings, $decimals );
	}

	/**
	 * A price for a whole line, with or without tax.
	 *
	 * @param \WC_Product $product  Product.
	 * @param string      $price    Unit price.
	 * @param int         $quantity Quantity.
	 * @param bool        $with_tax Whether the cart shows prices with tax.
	 * @return float
	 */
	private static function line_price( \WC_Product $product, $price, $quantity, $with_tax ) {
		$args = array(
			'qty'   => $quantity,
			'price' => $price,
		);

		return (float) ( $with_tax ? wc_get_price_including_tax( $product, $args ) : wc_get_price_excluding_tax( $product, $args ) );
	}
}
