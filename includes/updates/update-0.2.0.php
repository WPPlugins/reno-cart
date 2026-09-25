<?php // phpcs:ignore WordPress.Files.FileName.NotHyphenatedLowercase -- update files are named after their release (update-X.Y.Z.php), as in other ShapedPlugin plugins.
/**
 * Data update for 0.2.0: RenoCart → ShapedCart.
 *
 * Copies RenoCart's options to their ShapedCart names and renames the stored
 * 'reno' icon key to 'shaped' (same glyph) on the way. Literal names on
 * purpose: this is a record of what shipped, not something that should
 * follow later renames.
 *
 * Non-destructive: the RenoCart rows are left in place so a rollback to 0.1.x
 * still finds its settings. A copy never overwrites an option that already
 * exists under the new name. Two concurrent first requests may both run this;
 * they write the same value, so that's harmless.
 *
 * reno_cart_current_version isn't copied: Migrations records the version.
 *
 * Included by Migrations::run(). Returns false if a copy failed, so the update
 * is retried on the next request.
 *
 * @package ShapedCart
 */

defined( 'ABSPATH' ) || exit;

$shaped_cart_renamed_options = array(
	'reno_cart_settings'                => 'shaped_cart_settings',
	'reno_cart_first_activated_version' => 'shaped_cart_first_activated_version',
	'reno_cart_first_activated_date'    => 'shaped_cart_first_activated_date',
);
$shaped_cart_icon_fields     = array( 'hdrIconKey', 'bubbleIcon', 'menuIconKey' );
$shaped_cart_renamed_icons   = array( 'reno' => 'shaped' );
$shaped_cart_complete        = true;

foreach ( $shaped_cart_renamed_options as $shaped_cart_legacy => $shaped_cart_current ) {
	$shaped_cart_value = get_option( $shaped_cart_legacy, null );

	if ( null === $shaped_cart_value || false !== get_option( $shaped_cart_current, false ) ) {
		continue;
	}

	if ( 'shaped_cart_settings' === $shaped_cart_current && is_array( $shaped_cart_value ) ) {
		foreach ( $shaped_cart_icon_fields as $shaped_cart_field ) {
			if ( isset( $shaped_cart_value[ $shaped_cart_field ] ) && is_string( $shaped_cart_value[ $shaped_cart_field ] ) && isset( $shaped_cart_renamed_icons[ $shaped_cart_value[ $shaped_cart_field ] ] ) ) {
				$shaped_cart_value[ $shaped_cart_field ] = $shaped_cart_renamed_icons[ $shaped_cart_value[ $shaped_cart_field ] ];
			}
		}
	}

	if ( ! add_option( $shaped_cart_current, $shaped_cart_value, '', false ) && false === get_option( $shaped_cart_current, false ) ) {
		$shaped_cart_complete = false;
	}
}

return $shaped_cart_complete;
