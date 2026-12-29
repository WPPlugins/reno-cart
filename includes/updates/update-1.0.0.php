<?php // phpcs:ignore WordPress.Files.FileName.NotHyphenatedLowercase -- update files are named after their release (update-X.Y.Z.php), as in other ShapedPlugin plugins.
/**
 * Data update for 1.0.0: seed the new colors from the drawer's own.
 *
 * Until 1.0.0 the free shipping bar had no background of its own (it showed
 * the drawer background), and the secondary buttons used the drawer text
 * color. 1.0.0 gives these places their own color settings, whose fixed
 * defaults match the default drawer. On a site that saved its own drawer
 * colors, those fixed defaults would change the look (a white strip behind
 * the bar on a beige drawer), so the saved colors are copied over:
 *
 * - cartBg        → freeShippingBg, cartHdrBg, cartItemBg
 * - cartTextColor → cartBtn2Color, cartHdrText
 *
 * Only keys that aren't saved yet are set. That makes it safe to run more
 * than once (a -beta build runs it, then 1.0.0 runs it again) and it never
 * overwrites a value saved since. A site with no saved settings renders the
 * defaults and needs nothing. Literal key names on purpose: this is a record
 * of what shipped.
 *
 * Included by Migrations::run(). Returns false if the write failed, so the
 * update is retried on the next request.
 *
 * @package ShapedCart
 */

defined( 'ABSPATH' ) || exit;

$shaped_cart_settings = get_option( 'shaped_cart_settings', false );

if ( ! is_array( $shaped_cart_settings ) ) {
	return true;
}

$shaped_cart_seeds   = array(
	'cartBg'        => array( 'freeShippingBg', 'cartHdrBg', 'cartItemBg' ),
	'cartTextColor' => array( 'cartBtn2Color', 'cartHdrText' ),
);
$shaped_cart_changed = false;

foreach ( $shaped_cart_seeds as $shaped_cart_source => $shaped_cart_targets ) {
	if ( ! isset( $shaped_cart_settings[ $shaped_cart_source ] ) || ! is_string( $shaped_cart_settings[ $shaped_cart_source ] ) ) {
		continue;
	}

	foreach ( $shaped_cart_targets as $shaped_cart_target ) {
		if ( ! array_key_exists( $shaped_cart_target, $shaped_cart_settings ) ) {
			$shaped_cart_settings[ $shaped_cart_target ] = $shaped_cart_settings[ $shaped_cart_source ];
			$shaped_cart_changed                         = true;
		}
	}
}

if ( ! $shaped_cart_changed ) {
	return true;
}

// update_option() also returns false when a concurrent request already
// wrote the same value; that counts as done.
return update_option( 'shaped_cart_settings', $shaped_cart_settings, false )
	|| get_option( 'shaped_cart_settings' ) === $shaped_cart_settings;
