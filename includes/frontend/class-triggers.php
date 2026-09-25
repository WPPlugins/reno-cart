<?php
/**
 * Storefront cart triggers: the floating cart bubble and the menu cart
 * (shortcode + injected nav-menu item).
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

use ShapedPlugin\ShapedCart\Icons;
use ShapedPlugin\ShapedCart\Settings\Settings_Repository;

defined( 'ABSPATH' ) || exit;

/**
 * Renders the floating bubble and menu cart triggers.
 */
class Triggers {

	/**
	 * Settings repository.
	 *
	 * @var Settings_Repository
	 */
	private $settings;

	/**
	 * Allowed HTML for WooCommerce-core-generated markup (price/subtotal
	 * formatters) — additive on top of the 'post' context defaults, which
	 * alone drop the `<bdi>` this markup relies on.
	 *
	 * @return array<string, array<string, bool>>
	 */
	private static function html_allowlist() {
		$allowed = wp_kses_allowed_html( 'post' );

		$allowed['bdi']               = array( 'class' => true );
		$allowed['span']['class']     = true;
		$allowed['span']['translate'] = true;

		return $allowed;
	}

	/**
	 * Constructor.
	 *
	 * @param Settings_Repository $settings Settings repository.
	 */
	public function __construct( Settings_Repository $settings ) {
		$this->settings = $settings;

		add_action( 'wp_footer', array( $this, 'render_bubble' ) );
		add_shortcode( 'shaped_cart_menu', array( $this, 'render_menu_cart_shortcode' ) );
		// Pre-rebrand (RenoCart) name. Kept permanently: it's saved in merchants'
		// post content, widgets and page-builder data, which is never rewritten.
		add_shortcode( 'reno_menu_cart', array( $this, 'render_menu_cart_shortcode' ) );
		add_filter( 'wp_nav_menu_items', array( $this, 'inject_menu_cart' ), 10, 2 );
	}

	/**
	 * Whether the current page is excluded by a "hide on" rule.
	 *
	 * @param array $hide_on Page-type keys the trigger should be hidden on.
	 * @return bool
	 */
	private function is_hidden_on_current_page( array $hide_on ) {
		$current = Page_Context::current();
		return '' !== $current && in_array( $current, $hide_on, true );
	}

	/**
	 * CSS classes that hide an element on devices not in $visibility.
	 *
	 * @param array $visibility Device keys the trigger should be visible on.
	 * @return string
	 */
	private function device_hide_classes( array $visibility ) {
		$classes = array();
		foreach ( array( 'desktop', 'tablet', 'mobile' ) as $device ) {
			if ( ! in_array( $device, $visibility, true ) ) {
				$classes[] = 'shaped-cart-hide-' . $device;
			}
		}
		return implode( ' ', $classes );
	}

	/**
	 * Output the floating bubble trigger.
	 */
	public function render_bubble() {
		if ( is_admin() || wp_doing_ajax() ) {
			return;
		}

		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['bubbleEnable'] ) || ! function_exists( 'WC' ) || ! WC()->cart ) {
			return;
		}

		if ( $this->is_hidden_on_current_page( (array) $s['bubbleHideOn'] ) ) {
			return;
		}

		$count       = WC()->cart->get_cart_contents_count();
		$hide_empty  = ! empty( $s['bubbleHideEmpty'] ) && 0 === $count;
		$device_hide = $this->device_hide_classes( (array) $s['bubbleVisibility'] );

		printf(
			'<div id="shaped-cart-bubble" class="shaped-cart-bubble shaped-cart-bubble--%1$s %2$s" role="button" tabindex="0" data-shaped-cart-open="1" data-hide-empty="%3$s" aria-label="%4$s" style="display:%5$s">',
			esc_attr( $s['bubblePosition'] ),
			esc_attr( $device_hide ),
			esc_attr( ! empty( $s['bubbleHideEmpty'] ) ? '1' : '0' ),
			esc_attr__( 'Open cart', 'reno-cart' ),
			$hide_empty ? 'none' : ''
		);

		echo Icons::svg( $s['bubbleIcon'], 'shaped-cart-bubble__icon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning.

		if ( ! empty( $s['bubbleShowCount'] ) ) {
			printf( '<span class="shaped-cart-bubble__count" data-shaped-cart-count>%s</span>', esc_html( (string) $count ) );
		}

		echo '</div>';
	}

	/**
	 * `[shaped_cart_menu]` (and legacy `[reno_menu_cart]`) shortcode output.
	 *
	 * @return string
	 */
	public function render_menu_cart_shortcode() {
		return $this->menu_cart_markup();
	}

	/**
	 * Append the menu cart trigger to the merchant-chosen nav menu.
	 *
	 * @param string   $items Existing menu items HTML.
	 * @param \stdClass $args  wp_nav_menu() args, including ->menu.
	 * @return string
	 */
	public function inject_menu_cart( $items, $args ) {
		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['menuEnable'] ) || '' === $s['menuAddTo'] ) {
			return $items;
		}

		$target = wp_get_nav_menu_object( $args->menu );
		if ( ! $target || (string) $target->term_id !== (string) $s['menuAddTo'] ) {
			return $items;
		}

		return $items . '<li class="menu-item shaped-cart-menu-item">' . $this->menu_cart_markup() . '</li>';
	}

	/**
	 * Shared markup for the menu cart trigger (icon + optional count/total).
	 *
	 * @return string
	 */
	private function menu_cart_markup() {
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return '';
		}

		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['menuEnable'] ) ) {
			return '';
		}

		if ( $this->is_hidden_on_current_page( (array) $s['menuHideOn'] ) ) {
			return '';
		}

		$count = WC()->cart->get_cart_contents_count();

		$html = '<a href="' . esc_url( wc_get_cart_url() ) . '" class="shaped-cart-menu-trigger" data-shaped-cart-open="1" aria-label="' . esc_attr__( 'Open cart', 'reno-cart' ) . '">';

		$html .= '<span class="shaped-cart-menu-trigger__icon-wrap">';
		$html .= Icons::svg( $s['menuIconKey'], 'shaped-cart-menu-trigger__icon' );

		if ( ! empty( $s['menuShowCount'] ) ) {
			$html .= '<span class="shaped-cart-menu-trigger__count" data-shaped-cart-count>' . esc_html( (string) $count ) . '</span>';
		}
		$html .= '</span>';

		if ( ! empty( $s['menuShowTotal'] ) ) {
			$html .= wp_kses( '<span class="shaped-cart-menu-trigger__total" data-shaped-cart-total>' . WC()->cart->get_cart_subtotal() . '</span>', self::html_allowlist() );
		}

		$html .= '</a>';

		return $html;
	}
}
