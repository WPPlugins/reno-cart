<?php
/**
 * Uninstall routine.
 *
 * Removes the plugin's settings and install/version-tracking metadata if the
 * merchant opted into that via
 * Settings ▸ Advanced ▸ "Delete Data on Uninstall".
 *
 * WordPress runs this file without loading the plugin, so it can't rely on
 * the settings migration having run: a plugin updated while inactive and
 * then deleted still only has its RenoCart (≤ 0.1.x) options. Both sets are
 * checked and removed together.
 *
 * @package ShapedCart
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

$shaped_cart_settings = get_option( 'shaped_cart_settings', null );

if ( null === $shaped_cart_settings ) {
	$shaped_cart_settings = get_option( 'reno_cart_settings', array() );
}

$shaped_cart_delete_data = is_array( $shaped_cart_settings ) && ! empty( $shaped_cart_settings['deleteData'] );

if ( $shaped_cart_delete_data ) {
	$shaped_cart_options = array(
		'shaped_cart_settings',
		'shaped_cart_first_activated_version',
		'shaped_cart_first_activated_date',
		'shaped_cart_db_version',
		// Pre-rebrand copies, kept by the migration for rollback safety.
		'reno_cart_settings',
		'reno_cart_first_activated_version',
		'reno_cart_first_activated_date',
		'reno_cart_current_version',
	);

	foreach ( $shaped_cart_options as $shaped_cart_option ) {
		delete_option( $shaped_cart_option );
	}
}
