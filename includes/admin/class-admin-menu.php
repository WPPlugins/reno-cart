<?php
/**
 * Admin menu registration and React app asset loading.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Admin;

use ShapedPlugin\ShapedCart\Free_Shipping;

defined( 'ABSPATH' ) || exit;

/**
 * Registers the ShapedCart admin menu (a single React SPA page) and enqueues
 * the built app assets, scoped to this screen only.
 */
class Admin_Menu {

	const MENU_SLUG  = 'shaped-cart';
	const CAPABILITY = 'manage_woocommerce';

	/**
	 * Page hook suffix returned by add_menu_page().
	 *
	 * @var string
	 */
	private $hook = '';

	/**
	 * Page renderer.
	 *
	 * @var Admin_Page
	 */
	private $page;

	/**
	 * Register hooks.
	 */
	public function __construct() {
		$this->page = new Admin_Page();

		add_action( 'admin_menu', array( $this, 'register_menu' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_assets' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( SHAPED_CART_FILE ), array( $this, 'add_settings_link' ) );
	}

	/**
	 * Add a "Settings" link to the plugin's row on the Plugins screen,
	 * before the "Deactivate" link WordPress already put in $links.
	 *
	 * @param array $links Existing row action links.
	 * @return array
	 */
	public function add_settings_link( array $links ) {
		$settings_link = sprintf(
			'<a href="%s">%s</a>',
			esc_url( admin_url( 'admin.php?page=' . self::MENU_SLUG ) ),
			esc_html__( 'Settings', 'reno-cart' )
		);

		return array_merge( array( 'settings' => $settings_link ), $links );
	}

	/**
	 * Register the top-level menu, positioned after WooCommerce. The React
	 * app owns all internal routing (Side Cart / Upsells / Settings), so one
	 * page backs every screen.
	 */
	public function register_menu() {
		$this->hook = add_menu_page(
			__( 'ShapedCart', 'reno-cart' ),
			__( 'ShapedCart', 'reno-cart' ),
			self::CAPABILITY,
			self::MENU_SLUG,
			array( $this->page, 'render' ),
			self::menu_icon(),
			56
		);
	}

	/**
	 * The wp-admin menu icon as a base64 data URI. A plain white fill is what
	 * WP's own admin menu icons expect — core dims it to 60% opacity at rest
	 * and brightens it on hover/current via `#adminmenu .wp-menu-image.svg`,
	 * the same treatment every dashicon gets.
	 *
	 * @return string
	 */
	private static function menu_icon() {
		$svg = '<svg width="501" height="409" viewBox="0 0 501 409" fill="none" xmlns="http://www.w3.org/2000/svg">'
			. '<path d="M474.6 140.8H25.6C11.6 140.8 0 152.2 0 166.4V186.6C0 200.6 11.4 212.2 25.6 212.2H45.8L93.6 381.6C98.2 397.8 112.8 408.8 129.6 408.8H370.6C387.4 408.8 402.2 397.6 406.6 381.6L454.4 212.2H474.6C488.6 212.2 500.2 200.8 500.2 186.6V166.4C500.2 152.4 488.8 140.8 474.6 140.8ZM167.2 346.2C154.6 349.4 142 341.6 138.8 329L116.2 237.6C115.8 235.8 115.6 233.8 115.6 232C115.6 221.4 122.8 211.8 133.4 209.2C146 206 158.6 213.8 161.8 226.4L184.4 317.8C187.4 330.4 179.8 343 167.2 346.2ZM273.6 323.6C273.6 336.4 263 347 250.2 347C237.4 347 226.8 336.4 226.8 323.6V229.6C226.8 216.8 237.4 206.2 250.2 206.2C263 206.2 262.4 208.8 266.8 213C271 217.2 273.6 223 273.6 229.6V323.6ZM384.2 237.8L361.6 329.2C358.6 341.6 345.8 349.4 333.2 346.4C320.6 343.4 313 330.6 316 318L338.6 226.6C341.6 214.2 354.4 206.4 367 209.4C377.6 212 384.8 221.6 384.8 232.2C384.8 242.8 384.6 236 384.2 237.8Z" fill="white"/>'
			. '<path d="M449.8 115.2H389.6L366 65.8C362.6 58.8 355.6 54.4 348 54.4H152.4C144.6 54.4 137.6 58.8 134.4 65.8L110.8 115.2H50.6001L79.6001 54.4L91.4001 29.4C100 11.4 118 0 137.8 0H362.4C382.2 0 400.4 11.4 408.8 29.4L420.6 54.4L449.6 115.2H449.8Z" fill="white"/>'
			. '</svg>';

		return 'data:image/svg+xml;base64,' . base64_encode( $svg ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- standard WP admin-menu SVG icon encoding, not obfuscation.
	}

	/**
	 * Enqueue the built React app on this plugin's screen only.
	 *
	 * @param string $hook_suffix Current admin page hook.
	 */
	public function enqueue_assets( $hook_suffix ) {
		if ( $hook_suffix !== $this->hook ) {
			return;
		}

		$asset_file = SHAPED_CART_DIR . 'assets/build/index.asset.php';
		$deps       = array( 'wp-element', 'wp-components', 'wp-api-fetch', 'wp-i18n' );
		$version    = SHAPED_CART_VERSION;

		if ( is_readable( $asset_file ) ) {
			$asset   = require $asset_file;
			$deps    = isset( $asset['dependencies'] ) ? $asset['dependencies'] : $deps;
			$version = isset( $asset['version'] ) ? $asset['version'] : $version;
		}

		wp_enqueue_script(
			'shaped-cart-admin',
			SHAPED_CART_URL . 'assets/build/index.js',
			$deps,
			$version,
			true
		);

		wp_enqueue_style( 'wp-components' );
		if ( is_readable( SHAPED_CART_DIR . 'assets/build/style-index.css' ) ) {
			wp_enqueue_style(
				'shaped-cart-admin',
				SHAPED_CART_URL . 'assets/build/style-index.css',
				array( 'wp-components' ),
				$version
			);
		}

		wp_localize_script(
			'shaped-cart-admin',
			'shapedCartAdmin',
			array(
				'restRoot'  => esc_url_raw( rest_url( 'shaped-cart/v1/' ) ),
				'nonce'     => wp_create_nonce( 'wp_rest' ),
				'adminUrl'  => esc_url_raw( admin_url( 'admin.php?page=' . self::MENU_SLUG ) ),
				'currency'  => get_woocommerce_currency_symbol(),
				'version'   => SHAPED_CART_VERSION,
				'pluginUrl' => esc_url_raw( SHAPED_CART_URL ),
				// For the free shipping bar's goal note on the Upsells screen.
				'shipping'  => array(
					'enabled'     => wc_shipping_enabled(),
					'goals'       => Free_Shipping::configured_goals(),
					'settingsUrl' => esc_url_raw( admin_url( 'admin.php?page=wc-settings&tab=shipping' ) ),
				),
			)
		);

		wp_set_script_translations( 'shaped-cart-admin', 'reno-cart' );
	}
}
