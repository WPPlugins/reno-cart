<?php
/**
 * Activation routine.
 *
 * @package RenoCart
 */

namespace RenoCart;

defined( 'ABSPATH' ) || exit;

require_once RENO_CART_DIR . 'includes/settings/class-settings-schema.php';

/**
 * Runs on plugin activation, plus tracks version history on every load.
 */
class Install {

	/**
	 * Option storing the plugin version that was active the very first time
	 * this plugin was ever activated on this site. Set once, never touched
	 * again — see maybe_record_first_activation().
	 */
	const OPTION_FIRST_VERSION = 'reno_cart_first_activated_version';

	/**
	 * Option storing the date/time of that same first-ever activation.
	 */
	const OPTION_FIRST_DATE = 'reno_cart_first_activated_date';

	/**
	 * Option storing whatever version of the plugin last ran on this site.
	 * Kept in sync on every load (not just activation), since an update
	 * applied by WordPress's own updater never fires the activation hook.
	 */
	const OPTION_CURRENT_VERSION = 'reno_cart_current_version';

	/**
	 * Seed the settings option with defaults if it doesn't exist yet, and
	 * record the first-activation version/date if this is truly the first
	 * time. Never overwrites an existing settings option or first-activation
	 * record — reactivating the plugin must not discard a merchant's
	 * configuration or make it look like a brand new install.
	 */
	public static function activate() {
		if ( false === get_option( RENO_CART_OPTION, false ) ) {
			add_option( RENO_CART_OPTION, Settings\Settings_Schema::defaults(), '', false );
		}

		self::maybe_record_first_activation();
		self::sync_current_version();
	}

	/**
	 * Keep OPTION_CURRENT_VERSION in step with the code actually running.
	 * Cheap on every request that isn't right after an update: a single
	 * cached option read and a string comparison, no write.
	 */
	public static function sync_current_version() {
		if ( RENO_CART_VERSION !== get_option( self::OPTION_CURRENT_VERSION ) ) {
			update_option( self::OPTION_CURRENT_VERSION, RENO_CART_VERSION, false );
		}
	}

	/**
	 * Record the first-activation version/date, but only the very first time
	 * this ever runs on this site — every activation after that leaves both
	 * values exactly as they were.
	 */
	private static function maybe_record_first_activation() {
		if ( false === get_option( self::OPTION_FIRST_VERSION, false ) ) {
			add_option( self::OPTION_FIRST_VERSION, RENO_CART_VERSION, '', false );
		}

		if ( false === get_option( self::OPTION_FIRST_DATE, false ) ) {
			add_option( self::OPTION_FIRST_DATE, current_time( 'mysql' ), '', false );
		}
	}
}
