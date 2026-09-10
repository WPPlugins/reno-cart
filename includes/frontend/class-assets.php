<?php
/**
 * Storefront asset loading: the drawer/trigger CSS and JS, plus the CSS
 * custom properties and small data payload the frontend script needs.
 *
 * @package RenoCart
 */

namespace RenoCart\Frontend;

use RenoCart\Settings\Settings_Repository;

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
			'reno-cart-frontend',
			RENO_CART_URL . 'assets/frontend/drawer.css',
			array(),
			RENO_CART_VERSION
		);

		wp_add_inline_style( 'reno-cart-frontend', wp_strip_all_tags( $this->custom_properties_css( $s ) ) );

		wp_enqueue_script(
			'reno-cart-frontend',
			RENO_CART_URL . 'assets/frontend/drawer.js',
			array(),
			RENO_CART_VERSION,
			true
		);

		wp_add_inline_script(
			'reno-cart-frontend',
			'var renoCartFrontend = ' . wp_json_encode(
				array(
					'storeApiRoot'  => esc_url_raw( rest_url( 'wc/store/v1/' ) ),
					'nonce'         => wp_create_nonce( 'wc_store_api' ),
					'autoOpen'      => ! empty( $s['autoOpen'] ),
					'showRegular'   => ! empty( $s['showRegular'] ),
					'prodSavings'   => ! empty( $s['prodSavings'] ),
					'savingsText'   => $s['savingsText'],
					'totalStyle'    => $s['totalStyle'],
					'showShipping'  => ! empty( $s['showShipping'] ),
					'shippingLabel' => $s['shippingLabel'],
					'undoWindow'    => 0,
					'i18n'         => array(
						'itemAdded'    => __( '{name} added to your cart.', 'reno-cart' ),
						'itemRemoved'  => __( 'Item removed from your cart.', 'reno-cart' ),
						'error'        => __( 'Something went wrong. Please try again.', 'reno-cart' ),
						'shippingFree' => __( 'Free!', 'reno-cart' ),
					),
				)
			) . ';',
			'before'
		);
	}

	/**
	 * Build a `:root{--reno-cart-*}` block from the color/size settings.
	 *
	 * Every value written here has already been validated as a hex color or
	 * a clamped CSS dimension (e.g. "440px", "50%") in Settings_Repository —
	 * esc_attr() is still applied as defense in depth.
	 *
	 * @param array $s Effective settings.
	 * @return string
	 */
	private function custom_properties_css( array $s ) {
		$vars = array(
			'--reno-cart-width'         => $s['cartWidth'],
			'--reno-cart-width-tablet'  => $s['cartWidthTablet'],
			'--reno-cart-width-mobile'  => $s['cartWidthMobile'],
			'--reno-cart-radius'        => $s['cartBtnRadius'],
			'--reno-cart-bg'            => $s['cartBg'],
			'--reno-cart-text'          => $s['cartTextColor'],
			'--reno-cart-text-muted'    => $s['cartTextMuted'],
			'--reno-cart-border'        => $s['cartBorder'],
			'--reno-cart-field-border'  => $s['cartFieldBorder'],
			'--reno-cart-accent'        => $s['cartBtnBg'],
			'--reno-cart-accent-text'   => $s['cartBtnColor'],
			'--reno-cart-regular-color' => $s['regularColor'],
			'--reno-cart-save-color'    => $s['cartSaveColor'],
			'--reno-cart-bubble-x'      => $s['bubbleOffsetX'],
			'--reno-cart-bubble-y'      => $s['bubbleOffsetY'],
			'--reno-cart-bubble-size'   => $s['bubbleSize'],
			'--reno-cart-bubble-radius' => $s['bubbleRadius'],
			'--reno-cart-bubble-bg'     => $s['bubbleColor'],
			'--reno-cart-bubble-icon'   => $s['bubbleIconColor'],
			'--reno-cart-bubble-badge'  => $s['bubbleBadgeColor'],
			'--reno-cart-bubble-count'  => $s['bubbleCountColor'],
			'--reno-cart-menu-icon'     => $s['menuTextColor'],
			'--reno-cart-menu-badge'    => $s['menuCountBg'],
			'--reno-cart-menu-count'    => $s['menuCountColor'],
			'--reno-cart-menu-icon-size' => $s['menuIconSize'],
		);

		$decls = array();
		foreach ( $vars as $name => $value ) {
			$decls[] = esc_attr( $name ) . ':' . esc_attr( $value );
		}

		return ':root{' . implode( ';', $decls ) . '}';
	}
}
