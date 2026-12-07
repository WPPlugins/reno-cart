<?php
/**
 * Storefront asset loading: the drawer/trigger CSS and JS, plus the CSS
 * custom properties and small data payload the frontend script needs.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

use ShapedPlugin\ShapedCart\Settings\Settings_Repository;

defined( 'ABSPATH' ) || exit;

/**
 * Enqueues frontend assets, scoped to the storefront only.
 */
class Assets {

	/**
	 * Settings repository.
	 *
	 * @var Settings_Repository
	 */
	private $settings;

	/**
	 * Constructor.
	 *
	 * @param Settings_Repository $settings Settings repository.
	 */
	public function __construct( Settings_Repository $settings ) {
		$this->settings = $settings;

		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue' ) );
	}

	/**
	 * Enqueue CSS/JS and localize the runtime config.
	 */
	public function enqueue() {
		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || ! function_exists( 'WC' ) ) {
			return;
		}

		wp_enqueue_style(
			'shaped-cart-frontend',
			SHAPED_CART_URL . 'assets/frontend/drawer.css',
			array(),
			SHAPED_CART_VERSION
		);

		wp_add_inline_style( 'shaped-cart-frontend', wp_strip_all_tags( $this->custom_properties_css( $s ) ) );

		wp_enqueue_script(
			'shaped-cart-frontend',
			SHAPED_CART_URL . 'assets/frontend/drawer.js',
			array(),
			SHAPED_CART_VERSION,
			true
		);

		wp_add_inline_script(
			'shaped-cart-frontend',
			'var shapedCartFrontend = ' . wp_json_encode(
				array(
					'storeApiRoot'  => esc_url_raw( rest_url( 'wc/store/v1/' ) ),
					'nonce'         => wp_create_nonce( 'wc_store_api' ),
					'autoOpen'      => ! empty( $s['autoOpen'] ),
					'showVariation' => ! empty( $s['prodShowVariation'] ),
					'showItemData'  => ! empty( $s['prodShowItemData'] ),
					'showQty'       => ! empty( $s['prodShowQty'] ),
					'showRegular'   => ! empty( $s['showRegular'] ),
					'prodSavings'   => ! empty( $s['prodSavings'] ),
					'savingsText'   => $s['savingsText'],
					'totalStyle'    => $s['totalStyle'],
					'showShipping'  => ! empty( $s['showShipping'] ),
					'shippingLabel' => $s['shippingLabel'],
					// Already reduced to emphasis tags by the inline_html
					// sanitizer; drawer.js sanitizes them again before use.
					'freeShipping'  => array(
						'text'        => $s['freeShippingText'],
						'reachedText' => $s['freeShippingReachedText'],
					),
					'undoWindow'    => 0,
					'i18n'          => array(
						'itemAdded'        => __( '{name} added to your cart.', 'reno-cart' ),
						'itemRemoved'      => __( 'Item removed from your cart.', 'reno-cart' ),
						'error'            => __( 'Something went wrong. Please try again.', 'reno-cart' ),
						'shippingFree'     => __( 'Free!', 'reno-cart' ),
						// Same strings as the server-rendered drawer markup.
						'removeItem'       => __( 'Remove item', 'reno-cart' ),
						'quantity'         => __( 'Quantity', 'reno-cart' ),
						'decreaseQuantity' => __( 'Decrease quantity', 'reno-cart' ),
						'increaseQuantity' => __( 'Increase quantity', 'reno-cart' ),
						'coupon'           => __( 'Coupon', 'reno-cart' ),
						'removeCoupon'     => __( 'Remove coupon', 'reno-cart' ),
						/* translators: Screen-reader announcement after a cart change. {count}: number of items in the cart. */
						'itemsInCart'      => __( 'Items in cart: {count}', 'reno-cart' ),
					),
				),
				// Hex-escape < > & ' " so no setting can open "<!--" or
				// "<script" inside this inline script element.
				JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
			) . ';',
			'before'
		);
	}

	/**
	 * Build a `:root{--shaped-cart-*}` block from the color/size settings.
	 *
	 * Every value written here has already been validated as a hex color, a
	 * clamped CSS dimension (e.g. "440px", "50%") or a clamped integer in
	 * Settings_Repository — esc_attr() is still applied as defense in depth.
	 *
	 * @param array $s Effective settings.
	 * @return string
	 */
	private function custom_properties_css( array $s ) {
		$vars = array(
			'--shaped-cart-width'          => $s['cartWidth'],
			'--shaped-cart-width-tablet'   => $s['cartWidthTablet'],
			'--shaped-cart-width-mobile'   => $s['cartWidthMobile'],
			'--shaped-cart-radius'         => $s['cartBtnRadius'],
			'--shaped-cart-bg'             => $s['cartBg'],
			'--shaped-cart-text'           => $s['cartTextColor'],
			'--shaped-cart-text-muted'     => $s['cartTextMuted'],
			'--shaped-cart-border'         => $s['cartBorder'],
			'--shaped-cart-field-border'   => $s['cartFieldBorder'],
			'--shaped-cart-accent'         => $s['cartBtnBg'],
			'--shaped-cart-accent-text'    => $s['cartBtnColor'],
			'--shaped-cart-regular-color'  => $s['regularColor'],
			'--shaped-cart-save-color'     => $s['cartSaveColor'],
			'--shaped-cart-bubble-x'       => $s['bubbleOffsetX'],
			'--shaped-cart-bubble-y'       => $s['bubbleOffsetY'],
			'--shaped-cart-bubble-size'    => $s['bubbleSize'],
			'--shaped-cart-bubble-radius'  => $s['bubbleRadius'],
			'--shaped-cart-bubble-bg'      => $s['bubbleColor'],
			'--shaped-cart-bubble-icon'    => $s['bubbleIconColor'],
			'--shaped-cart-bubble-badge'   => $s['bubbleBadgeColor'],
			'--shaped-cart-bubble-count'   => $s['bubbleCountColor'],
			'--shaped-cart-menu-icon'      => $s['menuTextColor'],
			'--shaped-cart-menu-badge'     => $s['menuCountBg'],
			'--shaped-cart-menu-count'     => $s['menuCountColor'],
			'--shaped-cart-menu-icon-size' => $s['menuIconSize'],
			'--shaped-cart-fsb-fill'       => $s['freeShippingFill'],
			'--shaped-cart-fsb-track'      => $s['freeShippingTrack'],
			'--shaped-cart-fsb-height'     => (int) $s['freeShippingHeight'] . 'px',
		);

		$decls = array();
		foreach ( $vars as $name => $value ) {
			$decls[] = esc_attr( $name ) . ':' . esc_attr( $value );
		}

		return ':root{' . implode( ';', $decls ) . '}';
	}
}
