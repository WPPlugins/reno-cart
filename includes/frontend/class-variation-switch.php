<?php
/**
 * Variation switching for the Qty badge layout's Edit panel: the shopper
 * picks other options for a cart line, and the line becomes that variation.
 *
 * The Store API has no "change variation" route. drawer.js calls the Store
 * API's own route for custom cart changes, `cart/extensions`, with the
 * `shaped-cart` namespace; WooCommerce runs handle(), recalculates the cart
 * and returns the full cart response, as every other cart route does.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

use Automattic\WooCommerce\StoreApi\Exceptions\RouteException;
use Automattic\WooCommerce\StoreApi\Utilities\CartController;

defined( 'ABSPATH' ) || exit;

/**
 * Swaps a cart line to another variation of the same product: the old line
 * is removed and the new variation added through the Store API's own
 * add-to-cart, with the line's quantity and custom data, in the line's
 * place. On any failure the cart is put back as it was.
 *
 * Not done in place (changing the line's variation and data): the cart item
 * key is a hash of the product, variation and item data, so a stale key
 * would break merging on later adds, and the stock checks and other plugins'
 * add-to-cart validation would be skipped.
 */
class Variation_Switch {

	/**
	 * The `cart/extensions` namespace, shared with ShapedCart's Store API data.
	 *
	 * @var string
	 */
	const STORE_API_NAMESPACE = 'shaped-cart';

	/**
	 * The one action the callback handles.
	 *
	 * @var string
	 */
	const ACTION = 'switch_variation';

	/**
	 * Keys bundle and composite plugins put on the lines they manage, parents
	 * and children alike. Their lines change with their parent, never alone.
	 *
	 * @var string[]
	 */
	const MANAGED_LINE_KEYS = array( 'bundled_by', 'bundled_items', 'composite_parent', 'composite_children', 'composite_data' );

	/**
	 * A cart line's own WooCommerce keys, which an add sets afresh. Every
	 * other key is the line's custom data, and moves to the new line.
	 *
	 * @var string[]
	 */
	const CORE_KEYS = array( 'key', 'product_id', 'variation_id', 'variation', 'quantity', 'data', 'data_hash', 'line_tax_data', 'line_subtotal', 'line_subtotal_tax', 'line_total', 'line_tax' );

	/**
	 * The swap made during this request, as `from` and `to` cart item keys,
	 * for the cart response (Drawer_Renderer::store_api_cart_data()).
	 *
	 * @var array{from: string, to: string}|null
	 */
	private static $switched = null;

	/**
	 * Register the `cart/extensions` callback once WooCommerce Blocks has
	 * loaded, which may already have happened by now.
	 */
	public function __construct() {
		if ( did_action( 'woocommerce_blocks_loaded' ) ) {
			$this->register();
		} else {
			add_action( 'woocommerce_blocks_loaded', array( $this, 'register' ) );
		}
	}

	/**
	 * Register handle() with the Store API.
	 */
	public function register() {
		if ( ! function_exists( 'woocommerce_store_api_register_update_callback' ) ) {
			return;
		}

		woocommerce_store_api_register_update_callback(
			array(
				'namespace' => self::STORE_API_NAMESPACE,
				'callback'  => array( $this, 'handle' ),
			)
		);
	}

	/**
	 * The swap made during this request, or null.
	 *
	 * @return array{from: string, to: string}|null
	 */
	public static function switched() {
		return self::$switched;
	}

	/**
	 * Whether a cart line can switch to another variation, and what the Edit
	 * panel needs for it: the parent product and the line's current value of
	 * each variation attribute, raw (term slugs, custom values as stored).
	 * The Store API's own `variation` field holds display names, which
	 * swatch plugins change, so it can't pre-fill the selects.
	 *
	 * A line can switch when it's a variation of a product the shopper can
	 * view (the Store API product route refuses others) with more than one
	 * visible variation, and isn't managed by a bundle or composite, or
	 * declared another line's child.
	 *
	 * @param array $cart_item Cart item.
	 * @return array{parent: int, attributes: array<int, array{key: string, name: string, value: string}>}|null
	 */
	public static function switch_data( array $cart_item ) {
		$product = isset( $cart_item['data'] ) ? $cart_item['data'] : null;
		if ( ! $product instanceof \WC_Product_Variation || ! class_exists( CartController::class ) ) {
			return null;
		}

		foreach ( self::MANAGED_LINE_KEYS as $managed_key ) {
			if ( ! empty( $cart_item[ $managed_key ] ) ) {
				return null;
			}
		}

		// WooCommerce 11.3+: plugins declare a line's parent line with this filter.
		$parent_item_key = apply_filters( 'woocommerce_store_api_cart_item_parent_item_key', null, $cart_item, isset( $cart_item['key'] ) ? $cart_item['key'] : '' ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WooCommerce's own filter.
		if ( is_string( $parent_item_key ) && '' !== $parent_item_key ) {
			return null;
		}

		$parent = wc_get_product( $product->get_parent_id() );
		if ( ! $parent instanceof \WC_Product_Variable || ! self::is_viewable( $parent ) || count( $parent->get_visible_children() ) < 2 ) {
			return null;
		}

		$attributes = array();
		foreach ( $parent->get_attributes() as $attribute ) {
			if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
				continue;
			}
			// The key WooCommerce's cart and CartController use, e.g. attribute_pa_color.
			$key          = wc_variation_attribute_name( $attribute->get_name() );
			$attributes[] = array(
				'key'   => $key,
				// As the Store API product route names it, so drawer.js can match the two.
				'name'  => wc_attribute_label( $attribute->get_name(), $parent ),
				'value' => isset( $cart_item['variation'][ $key ] ) ? (string) $cart_item['variation'][ $key ] : '',
			);
		}

		if ( ! $attributes ) {
			return null;
		}

		return array(
			'parent'     => $parent->get_id(),
			'attributes' => $attributes,
		);
	}

	/**
	 * Whether the Store API serves the product to this shopper: the rule of
	 * its single product route (WC_Product::is_publicly_viewable(), since
	 * WooCommerce 11.1), or published on older versions.
	 *
	 * @param \WC_Product $product Product.
	 * @return bool
	 */
	private static function is_viewable( \WC_Product $product ) {
		if ( method_exists( $product, 'is_publicly_viewable' ) ) {
			return $product->is_publicly_viewable();
		}
		return 'publish' === $product->get_status();
	}

	/**
	 * The `cart/extensions` callback: swap a line to the variation the
	 * shopper picked.
	 *
	 * `$data`: `action` ('switch_variation'), `key` (the line's cart item
	 * key) and `variation` (`[ { attribute: 'attribute_pa_color', value } ]`).
	 * The quantity and custom data come from the line, never the request.
	 *
	 * @param array $data Request data.
	 * @throws RouteException When the request is invalid or the swap fails; the cart is then unchanged.
	 */
	public function handle( $data ) {
		if ( ! is_array( $data ) || ! isset( $data['action'] ) || self::ACTION !== $data['action'] ) {
			throw new RouteException( 'shaped_cart_unknown_action', esc_html__( 'Unknown cart action.', 'reno-cart' ), 400 );
		}

		$cart = WC()->cart;
		$key  = isset( $data['key'] ) && is_string( $data['key'] ) ? $data['key'] : '';
		$line = '' !== $key ? $cart->get_cart_item( $key ) : array();
		if ( empty( $line ) ) {
			throw new RouteException( 'shaped_cart_invalid_item', esc_html__( 'This item is no longer in your cart.', 'reno-cart' ), 404 );
		}

		$switch = self::switch_data( $line );
		if ( null === $switch ) {
			throw new RouteException( 'shaped_cart_cannot_switch', esc_html__( 'The options of this item can\'t be changed here.', 'reno-cart' ), 400 );
		}

		$variation = self::requested_variation( $data, $switch );
		$unchanged = true;
		foreach ( $switch['attributes'] as $attribute ) {
			if ( ! isset( $variation[ $attribute['key'] ] ) || $variation[ $attribute['key'] ] !== $attribute['value'] ) {
				$unchanged = false;
				break;
			}
		}
		if ( $unchanged ) {
			return;
		}

		$contents  = $cart->get_cart_contents();
		$removed   = $cart->get_removed_cart_contents();
		$quantity  = wc_stock_amount( $line['quantity'] );
		$item_data = array_diff_key( $line, array_flip( self::CORE_KEYS ) );

		try {
			$cart->remove_cart_item( $key );

			$new_key = ( new CartController() )->add_to_cart(
				array(
					'id'             => $switch['parent'],
					'quantity'       => $quantity,
					'variation'      => self::store_api_variation( $variation, wc_get_product( $switch['parent'] ) ),
					'cart_item_data' => $item_data,
				)
			);

			// The line the new variation merged into, if it was in the cart already.
			$merged   = $new_key !== $key && isset( $contents[ $new_key ] );
			$expected = $merged ? wc_stock_amount( $contents[ $new_key ]['quantity'] ) + $quantity : $quantity;
			$current  = $cart->get_cart_contents();

			// add_to_cart() lowers the quantity to the variation's maximum
			// without an error; the shopper asked to keep it.
			if ( ! isset( $current[ $new_key ] ) || wc_stock_amount( $current[ $new_key ]['quantity'] ) !== $expected ) {
				throw new RouteException( 'shaped_cart_quantity_unavailable', esc_html__( 'This option isn\'t available in this quantity.', 'reno-cart' ), 400 );
			}

			$cart->set_cart_contents( self::in_old_order( $contents, $current, $key, $merged ? '' : $new_key ) );
			// remove_cart_item() offered the old line for the cart page's Undo.
			$cart->set_removed_cart_contents( $removed );
		} catch ( RouteException $error ) {
			$this->restore( $cart, $contents, $removed, $key, $quantity );
			throw $error;
		} catch ( \Throwable $error ) {
			$this->restore( $cart, $contents, $removed, $key, $quantity );
			throw new RouteException( 'shaped_cart_switch_failed', esc_html__( 'Couldn\'t update this item. Please try again.', 'reno-cart' ), 400 );
		}

		self::$switched = array(
			'from' => $key,
			'to'   => $new_key,
		);
	}

	/**
	 * The requested attribute values, keyed `attribute_…`, limited to the
	 * product's variation attributes. CartController sanitizes the values.
	 *
	 * @param array $data Request data.
	 * @param array $line What switch_data() returned for the line.
	 * @return array<string, string>
	 */
	private static function requested_variation( array $data, array $line ) {
		$known = wp_list_pluck( $line['attributes'], 'key' );
		$given = array();

		foreach ( isset( $data['variation'] ) && is_array( $data['variation'] ) ? $data['variation'] : array() as $pair ) {
			if ( ! is_array( $pair ) || ! isset( $pair['attribute'], $pair['value'] ) || ! is_scalar( $pair['value'] ) ) {
				continue;
			}
			if ( in_array( $pair['attribute'], $known, true ) ) {
				$given[ $pair['attribute'] ] = (string) $pair['value'];
			}
		}

		return $given;
	}

	/**
	 * Attribute values in the shape the Store API add-to-cart takes, under
	 * the attributes' own names (`Size`, `pa_color`): WooCommerce before 9.8
	 * refuses the `attribute_…` form.
	 *
	 * @param array<string, string> $variation Values keyed `attribute_…`.
	 * @param \WC_Product           $product   The variable product.
	 * @return array<int, array{attribute: string, value: string}>
	 */
	private static function store_api_variation( array $variation, \WC_Product $product ) {
		$pairs = array();
		foreach ( $product->get_attributes() as $attribute ) {
			$key = wc_variation_attribute_name( $attribute->get_name() );
			if ( isset( $variation[ $key ] ) ) {
				$pairs[] = array(
					'attribute' => $attribute->get_name(),
					'value'     => $variation[ $key ],
				);
			}
		}
		return $pairs;
	}

	/**
	 * The cart after the swap, in the order it had before: the new line where
	 * the old one was. A line the new variation merged into keeps its own
	 * place. Lines that add or remove hooks added or removed stay as those
	 * hooks left them; added ones go last.
	 *
	 * @param array  $before  Cart contents before the swap.
	 * @param array  $after   Cart contents after the add.
	 * @param string $old_key The swapped line's old key.
	 * @param string $new_key Its new key, or '' when it merged into another line.
	 * @return array
	 */
	private static function in_old_order( array $before, array $after, $old_key, $new_key ) {
		$ordered = array();

		foreach ( array_keys( $before ) as $key ) {
			$key = (string) $key;
			if ( $key === $old_key ) {
				$key = $new_key;
			}
			if ( '' !== $key && isset( $after[ $key ] ) && ! isset( $ordered[ $key ] ) ) {
				$ordered[ $key ] = $after[ $key ];
			}
		}

		return $ordered + $after;
	}

	/**
	 * Put the cart back as it was before the swap, and save it: the session
	 * and, for a signed-in shopper, the persistent cart, which the remove and
	 * the add already wrote. set_quantity() with the line's own quantity does
	 * both (calculate_totals() saves the session, and its
	 * `woocommerce_cart_item_set_quantity` action the persistent cart).
	 *
	 * @param \WC_Cart $cart     The cart.
	 * @param array    $contents Cart contents before the swap.
	 * @param array    $removed  Removed cart contents before the swap.
	 * @param string   $key      The line's key.
	 * @param int      $quantity The line's quantity.
	 */
	private function restore( \WC_Cart $cart, array $contents, array $removed, $key, $quantity ) {
		$cart->set_cart_contents( $contents );
		$cart->set_removed_cart_contents( $removed );
		$cart->set_quantity( $key, $quantity, true );
	}
}
