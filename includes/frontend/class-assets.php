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

		// wp-i18n: the item strings added in 1.0.0 use wp.i18n; the older
		// ones still come from the inline config below.
		wp_enqueue_script(
			'shaped-cart-frontend',
			SHAPED_CART_URL . 'assets/frontend/drawer.js',
			array( 'wp-i18n' ),
			SHAPED_CART_VERSION,
			true
		);
		wp_set_script_translations( 'shaped-cart-frontend', 'reno-cart' );

		wp_add_inline_script(
			'shaped-cart-frontend',
			'var shapedCartFrontend = ' . wp_json_encode(
				array(
					'storeApiRoot'  => esc_url_raw( rest_url( 'wc/store/v1/' ) ),
					'nonce'         => wp_create_nonce( 'wc_store_api' ),
					'autoOpen'      => ! empty( $s['autoOpen'] ),
					// Fly to cart runs only while the drawer doesn't open on
					// an add: the opening drawer already confirms it.
					'fly'           => ! empty( $s['bubbleEnable'] ) && ! empty( $s['bubbleFly'] ) && empty( $s['autoOpen'] ),
					'flyDuration'   => 'normal' === $s['bubbleFlySpeed'] ? 800 : 550,
					'showVariation' => ! empty( $s['prodShowVariation'] ),
					'showItemData'  => ! empty( $s['prodShowItemData'] ),
					'showQty'       => ! empty( $s['prodShowQty'] ),
					'layout'        => $s['prodLayout'],
					'qtyStyle'      => $s['qtyStyle'],
					'nameWords'     => (int) $s['prodNameWords'],
					'collapse'      => ! empty( $s['prodCollapseDetails'] ),
					'showRegular'   => ! empty( $s['showRegular'] ),
					'prodSavings'   => ! empty( $s['prodSavings'] ),
					'savingsText'   => $s['savingsText'],
					'savingsLabel'  => $s['savingsLabel'],
					'showShipping'  => ! empty( $s['showShipping'] ),
					'shippingLabel' => $s['shippingLabel'],
					// Already reduced to emphasis tags by the inline_html
					// sanitizer; drawer.js sanitizes them again before use.
					'freeShipping'  => array(
						'text'        => $s['freeShippingText'],
						'reachedText' => $s['freeShippingReachedText'],
						'tipText'     => $s['freeShippingRingTipText'],
					),
					// WooCommerce's own placeholder image, for an item without
					// one: the same markup the server prints for it.
					'placeholder'   => wp_kses( wc_placeholder_img( 'thumbnail' ), Drawer_Renderer::html_allowlist() ),
					// The same image as a URL, for the Product stack's
					// thumbnails (Triggers::stack_thumbs()).
					'noImageSrc'    => wc_placeholder_img_src( 'woocommerce_thumbnail' ),
					// The Store API's totals are always without tax, while
					// WC_Cart::get_cart_subtotal() follows the tax display and
					// adds a "(incl. tax)" / "(ex. tax)" label; drawer.js adds
					// both the same way (paintTotals()).
					'subtotalTax'   => $this->subtotal_tax_display(),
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
	 * How drawer.js shows the subtotal, to match WC_Cart::get_cart_subtotal():
	 * with tax or without, and the label it adds while the cart has tax.
	 *
	 * @return array{withTax: bool, label: string}
	 */
	private function subtotal_tax_display() {
		$with_tax = WC()->cart && WC()->cart->display_prices_including_tax();
		$label    = '';
		if ( $with_tax && ! wc_prices_include_tax() ) {
			$label = WC()->countries->inc_tax_or_vat();
		} elseif ( ! $with_tax && wc_prices_include_tax() ) {
			$label = WC()->countries->ex_tax_or_vat();
		}

		return array(
			'withTax' => (bool) $with_tax,
			'label'   => $label,
		);
	}

	/**
	 * The floating cart's radius as a length the wide styles and their inner
	 * buttons can use. A percentage (the 50% default) means a share of the
	 * Size, as it does on the square circle, but on a wide pill or capsule it
	 * would draw an oval, and an inner button would take it from its own
	 * size. So it becomes that share of the Size here.
	 *
	 * @param array $s Effective settings.
	 * @return string
	 */
	private function bubble_radius( array $s ) {
		$radius = (string) $s['bubbleRadius'];
		if ( '%' !== substr( $radius, -1 ) ) {
			return $radius;
		}
		$share = (float) $radius / 100;
		$size  = (string) $s['bubbleSize'];
		if ( 'px' === substr( $size, -2 ) ) {
			return round( (float) $size * $share, 2 ) . 'px';
		}
		return 'calc(' . $size . ' * ' . $share . ')';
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
			'--shaped-cart-fsb-bg'         => $s['freeShippingBg'],
			'--shaped-cart-fsb-fill'       => $s['freeShippingFill'],
			'--shaped-cart-fsb-track'      => $s['freeShippingTrack'],
			'--shaped-cart-fsb-height'     => (int) $s['freeShippingHeight'] . 'px',
			'--shaped-cart-stock-bg'       => $s['stockBg'],
			'--shaped-cart-stock-text'     => $s['stockColor'],
			'--shaped-cart-btn2-bg'        => $s['cartBtn2Bg'],
			'--shaped-cart-btn2-text'      => $s['cartBtn2Color'],
			'--shaped-cart-hdr-bg'         => $s['cartHdrBg'],
			'--shaped-cart-hdr-text'       => $s['cartHdrText'],
			'--shaped-cart-item-bg'        => $s['cartItemBg'],
			'--shaped-cart-thumb'          => (int) $s['prodImgSize'] . 'px',
		);

		// Floating cart styles (1.0.0).
		$vars += array(
			'--shaped-cart-bubble-r'            => $this->bubble_radius( $s ),
			'--shaped-cart-bubble-border-width' => (int) $s['bubbleBorderWidth'] . 'px',
			'--shaped-cart-bubble-border'       => $s['bubbleBorderColor'],
			'--shaped-cart-bubble-surface'      => $s['bubbleSurface'],
			'--shaped-cart-bubble-surface-text' => $s['bubbleSurfaceText'],
		);

		$decls = array();
		foreach ( $vars as $name => $value ) {
			$decls[] = esc_attr( $name ) . ':' . esc_attr( $value );
		}

		return ':root{' . implode( ';', $decls ) . '}';
	}
}
