<?php
/**
 * Activation routine.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart;

defined( 'ABSPATH' ) || exit;

require_once SHAPED_CART_DIR . 'includes/settings/class-settings-schema.php';
require_once SHAPED_CART_DIR . 'includes/class-migrations.php';

/**
 * Runs on plugin activation. (The current-version record is kept by Migrations.)
 */
class Install {

	/**
	 * Option storing the plugin version that was active the very first time
	 * this plugin was ever activated on this site. Set once, never touched
	 * again — see maybe_record_first_activation().
	 */
	const OPTION_FIRST_VERSION = 'shaped_cart_first_activated_version';

	/**
	 * Option storing the date/time of that same first-ever activation.
	 */
	const OPTION_FIRST_DATE = 'shaped_cart_first_activated_date';

	/**
	 * Seed the settings option with defaults if it doesn't exist yet, and
	 * record the first-activation version/date if this is truly the first
	 * time. Never overwrites an existing settings option or first-activation
	 * record — reactivating the plugin must not discard a merchant's
	 * configuration or make it look like a brand new install.
	 */
	public static function activate() {
		// Before seeding: a plugin updated while inactive and then reactivated
		// must carry its RenoCart settings over, not get fresh defaults that
		// would then block the update's copy.
		Migrations::run();

		if ( false === get_option( SHAPED_CART_OPTION, false ) ) {
			add_option( SHAPED_CART_OPTION, Settings\Settings_Schema::defaults(), '', false );
		}

		self::maybe_record_first_activation();
	}

	/**
	 * Record the first-activation version/date, but only the very first time
	 * this ever runs on this site — every activation after that leaves both
	 * values exactly as they were.
	 */
	private static function maybe_record_first_activation() {
		if ( false === get_option( self::OPTION_FIRST_VERSION, false ) ) {
			add_option( self::OPTION_FIRST_VERSION, SHAPED_CART_VERSION, '', false );
		}

		if ( false === get_option( self::OPTION_FIRST_DATE, false ) ) {
			add_option( self::OPTION_FIRST_DATE, current_time( 'mysql' ), '', false );
		}
	}
}
