<?php
/**
 * Uninstall routine.
 *
 * Removes the plugin's settings and install/version-tracking metadata if the
 * merchant opted into that via
 * Settings ▸ Advanced ▸ "Delete Data on Uninstall".
 *
 * @package RenoCart
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

$reno_cart_settings = get_option( 'reno_cart_settings', array() );

$reno_cart_delete_data = is_array( $reno_cart_settings ) && ! empty( $reno_cart_settings['deleteData'] );

if ( $reno_cart_delete_data ) {
	delete_option( 'reno_cart_settings' );
	delete_option( 'reno_cart_first_activated_version' );
	delete_option( 'reno_cart_first_activated_date' );
	delete_option( 'reno_cart_current_version' );
}
