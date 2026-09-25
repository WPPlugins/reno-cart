<?php
/**
 * Detects which of ShapedCart's known page types the current request is on,
 * so "hide on" rules can be enforced server-side rather than trusted to CSS.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * Maps the current request to one of the plugin's page-type keys.
 */
class Page_Context {

	/**
	 * Current page-type key, or '' if none of the known types match.
	 *
	 * @return string One of cart|checkout|thankyou|account|blog, or ''.
	 */
	public static function current() {
		if ( function_exists( 'is_order_received_page' ) && is_order_received_page() ) {
			return 'thankyou';
		}
		if ( function_exists( 'is_checkout' ) && is_checkout() ) {
			return 'checkout';
		}
		if ( function_exists( 'is_cart' ) && is_cart() ) {
			return 'cart';
		}
		if ( function_exists( 'is_account_page' ) && is_account_page() ) {
			return 'account';
		}
		// "Blog" means ordinary site content, not the shop catalogue — a
		// product category archive is still commercial, so it's excluded here
		// even though WordPress also considers it is_archive().
		$is_shop_context = ( function_exists( 'is_shop' ) && is_shop() )
			|| ( function_exists( 'is_product_taxonomy' ) && is_product_taxonomy() )
			|| is_post_type_archive( 'product' );

		if ( ! $is_shop_context && ( is_home() || is_singular( 'post' ) || is_category() || is_tag() || is_archive() ) ) {
			return 'blog';
		}
		return '';
	}
}
