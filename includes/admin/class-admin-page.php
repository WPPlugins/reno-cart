<?php
/**
 * Admin page renderer — the mount point for the React SPA.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Admin;

defined( 'ABSPATH' ) || exit;

/**
 * Outputs the container the React app mounts into.
 */
class Admin_Page {

	/**
	 * Render the admin page shell.
	 */
	public function render() {
		if ( ! current_user_can( Admin_Menu::CAPABILITY ) ) {
			return;
		}

		$built = is_readable( SHAPED_CART_DIR . 'assets/build/index.js' );

		echo '<div class="wrap shaped-cart-wrap">';
		echo '<div id="shaped-cart-app"></div>';

		if ( ! $built ) {
			echo '<div class="notice notice-warning" style="margin-top:20px"><p>';
			echo esc_html__( 'The ShapedCart admin app has not been built yet. Run "npm install && npm run build" inside the plugin folder.', 'reno-cart' );
			echo '</p></div>';
		}

		echo '</div>';
	}
}
