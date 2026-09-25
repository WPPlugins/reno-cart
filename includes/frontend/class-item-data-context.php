<?php
/**
 * Makes `is_cart()` true while ShapedCart collects cart item data, so add-on
 * plugins that only emit their fields on the cart page still show in the
 * drawer.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * Scoped cart-page context for the `woocommerce_get_item_data` filter.
 *
 * Some product add-on plugins (e.g. Advanced Product Fields for WooCommerce)
 * only add their fields to `woocommerce_get_item_data` when `is_cart()` or
 * `is_checkout()` is true. The drawer renders on every page, and its JS
 * refreshes through the Store API — neither is the cart page — so those
 * fields never reached it.
 *
 * Rather than defining WOOCOMMERCE_CART for the whole request (irreversible,
 * and it changes the behavior of anything else that checks is_cart()), this
 * wraps only the `woocommerce_get_item_data` filter run itself: a first-priority
 * callback switches `woocommerce_is_cart` on, a last-priority callback switches
 * it back off. It applies only when ShapedCart is the caller — its own
 * server-side render (see run()), or a Store API request sent by drawer.js
 * (flagged with the X-Shaped-Cart header) — so the Cart/Mini-Cart blocks and
 * every other Store API client are unaffected.
 */
class Item_Data_Context {

	/**
	 * Request header drawer.js sends with every Store API call.
	 */
	const HEADER = 'HTTP_X_SHAPED_CART';

	/**
	 * Whether a ShapedCart server-side render is currently collecting item data.
	 *
	 * @var bool
	 */
	private static $forced = false;

	/**
	 * Nesting depth of active woocommerce_get_item_data runs, so a filter
	 * callback that itself triggers the filter doesn't switch the context
	 * off early.
	 *
	 * @var int
	 */
	private $depth = 0;

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_filter( 'woocommerce_get_item_data', array( $this, 'enter' ), PHP_INT_MIN );
		add_filter( 'woocommerce_get_item_data', array( $this, 'leave' ), PHP_INT_MAX );
	}

	/**
	 * Run a callback with the cart-page item data context applied — used by
	 * Drawer_Renderer around its own woocommerce_get_item_data call.
	 *
	 * @param callable $callback Callback to run.
	 * @return mixed The callback's return value.
	 */
	public static function run( callable $callback ) {
		$previous     = self::$forced;
		self::$forced = true;

		try {
			return $callback();
		} finally {
			self::$forced = $previous;
		}
	}

	/**
	 * First callback on woocommerce_get_item_data: switch is_cart() on.
	 *
	 * @param mixed $item_data Item data, passed through unchanged.
	 * @return mixed
	 */
	public function enter( $item_data ) {
		if ( ! self::applies() ) {
			return $item_data;
		}

		if ( 0 === $this->depth ) {
			add_filter( 'woocommerce_is_cart', array( $this, 'force_cart' ), PHP_INT_MAX );
		}
		++$this->depth;

		return $item_data;
	}

	/**
	 * Last callback on woocommerce_get_item_data: switch is_cart() back off.
	 *
	 * @param mixed $item_data Item data, passed through unchanged.
	 * @return mixed
	 */
	public function leave( $item_data ) {
		if ( $this->depth > 0 ) {
			--$this->depth;
			if ( 0 === $this->depth ) {
				remove_filter( 'woocommerce_is_cart', array( $this, 'force_cart' ), PHP_INT_MAX );
			}
		}

		return $item_data;
	}

	/**
	 * `woocommerce_is_cart` callback. A dedicated method rather than
	 * `__return_true`, so remove_filter() can never detach another plugin's
	 * own `__return_true` on the same hook.
	 *
	 * @return bool
	 */
	public function force_cart() {
		return true;
	}

	/**
	 * Whether ShapedCart is the one collecting item data right now.
	 *
	 * @return bool
	 */
	private static function applies() {
		if ( self::$forced ) {
			return true;
		}

		return defined( 'REST_REQUEST' ) && REST_REQUEST && ! empty( $_SERVER[ self::HEADER ] );
	}
}
