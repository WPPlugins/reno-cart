<?php
/**
 * Main plugin bootstrap: singleton + autoloader.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart;

defined( 'ABSPATH' ) || exit;

/**
 * Core plugin class.
 */
final class Plugin {

	/**
	 * Singleton instance.
	 *
	 * @var Plugin|null
	 */
	private static $instance = null;

	/**
	 * Retrieve (and lazily create) the singleton instance.
	 *
	 * @return Plugin
	 */
	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
			self::$instance->boot();
		}

		return self::$instance;
	}

	/**
	 * Register the autoloader. Constructor is private to enforce the singleton.
	 */
	private function __construct() {
		spl_autoload_register( array( $this, 'autoload' ) );
	}

	/**
	 * PSR-4-ish autoloader.
	 *
	 * Maps `ShapedPlugin\ShapedCart\Settings\Settings_Repository` to
	 * `includes/settings/class-settings-repository.php`.
	 *
	 * @param string $class Fully-qualified class name.
	 */
	public function autoload( $class ) {
		if ( 0 !== strpos( $class, __NAMESPACE__ . '\\' ) ) {
			return;
		}

		$relative = substr( $class, strlen( __NAMESPACE__ . '\\' ) );
		$parts    = explode( '\\', $relative );
		$class_nm = array_pop( $parts );

		$file = 'class-' . str_replace( '_', '-', strtolower( $class_nm ) ) . '.php';
		$path = SHAPED_CART_DIR . 'includes/';

		if ( $parts ) {
			$path .= strtolower( implode( '/', $parts ) ) . '/';
		}

		$path .= $file;

		if ( is_readable( $path ) ) {
			require_once $path;
		}
	}

	/**
	 * Wire up plugin features.
	 */
	private function boot() {

		// First, so everything below reads updated data. Runs on every
		// request type and also records the current version; see Migrations.
		Migrations::run();

		$settings = new Settings\Settings_Repository();

		if ( is_admin() ) {
			new Admin\Admin_Menu();
		}

		( new Rest\Rest_Controller( $settings ) )->register();

		// Storefront rendering: drawer shell, triggers, and conditional asset loading.
		new Frontend\Drawer_Renderer( $settings );
		new Frontend\Triggers( $settings );
		new Frontend\Assets( $settings );

		// The Qty badge Edit panel's variation switching, on the Store API's
		// cart/extensions route. REST requests too, like the class below.
		new Frontend\Variation_Switch();

		// Cart-page context for add-ons that only emit item data on is_cart().
		// Registered unconditionally: it also has to run on drawer.js's Store
		// API (REST) requests, not just on storefront page loads.
		new Frontend\Item_Data_Context();
	}
}
