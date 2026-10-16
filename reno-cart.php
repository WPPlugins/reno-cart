<?php
/**
 * Plugin Name:       ShapedCart
 * Plugin URI:        https://shapedcart.com/
 * Description:       A fast, accessible slide-out cart drawer for WooCommerce, with a floating cart bubble and menu cart trigger.
 * Version:           0.3.0
 * Author:            ShapedPlugin
 * Author URI:        https://shapedplugin.com
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       reno-cart
 * Domain Path:       /languages
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  woocommerce
 * WC requires at least: 8.0
 * WC tested up to:   11.2.1
 *
 * @package ShapedCart
 */

defined( 'ABSPATH' ) || exit;

define( 'SHAPED_CART_VERSION', '0.3.0' );
// The revision of the extension contract other plugins build on: the
// `shaped_cart_after_items` action and the drawer's `shaped-cart:*` events.
// Raised only when that contract changes, never for an ordinary release.
define( 'SHAPED_CART_EXTENSION_API', 1 );
define( 'SHAPED_CART_FILE', __FILE__ );
define( 'SHAPED_CART_DIR', plugin_dir_path( __FILE__ ) );
define( 'SHAPED_CART_URL', plugin_dir_url( __FILE__ ) );
define( 'SHAPED_CART_BASE', plugin_basename( __FILE__ ) );
define( 'SHAPED_CART_OPTION', 'shaped_cart_settings' );

require_once SHAPED_CART_DIR . 'includes/class-plugin.php';

// Activation: seed the default settings option.
register_activation_hook(
	__FILE__,
	function () {
		require_once SHAPED_CART_DIR . 'includes/class-install.php';
		\ShapedPlugin\ShapedCart\Install::activate();
	}
);

// Declare HPOS (custom order tables) and cart/checkout blocks compatibility.
add_action(
	'before_woocommerce_init',
	function () {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', __FILE__, true );
		}
	}
);

/**
 * Boot the plugin once all plugins are loaded, guarding on WooCommerce.
 */
add_action(
	'plugins_loaded',
	function () {
		if ( ! class_exists( 'WooCommerce' ) ) {
			add_action(
				'admin_notices',
				function () {
					if ( ! current_user_can( 'activate_plugins' ) ) {
						return;
					}
					echo '<div class="notice notice-error"><p>';
					echo esc_html__( 'ShapedCart requires WooCommerce to be installed and active.', 'reno-cart' );
					echo '</p></div>';
				}
			);
			return;
		}

		\ShapedPlugin\ShapedCart\Plugin::instance();
	}
);
