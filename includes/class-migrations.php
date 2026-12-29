<?php
/**
 * Versioned data updates.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart;

defined( 'ABSPATH' ) || exit;

/**
 * Runs each release's data update once per site, in version order.
 *
 * Every release that changes stored data gets its own file under
 * includes/updates/, registered in UPDATES. Those files hold all renaming
 * logic, so the settings schema and sanitizer only ever see current keys.
 * (Old option names otherwise appear only in has_renocart_data() and in
 * uninstall.php's cleanup list.) Don't edit an update that has shipped; add
 * a new one.
 *
 * An update must be safe to run more than once: two concurrent first
 * requests can both run it, and a pre-release build (e.g. 0.3.0-beta.1)
 * runs the 0.3.0 update before the final 0.3.0 runs it again.
 *
 * Runs on every request while WooCommerce is active (see Plugin::boot()) and
 * at activation, before defaults are seeded (see Install::activate()).
 * Neither hook alone is enough: WordPress's updater, including background
 * auto-updates, never fires the activation hook, and gating on is_admin()
 * would leave the storefront rendering defaults until an admin happened to
 * log in.
 */
final class Migrations {

	/**
	 * Option recording this site's data version: the release whose data
	 * update ran last. Only Migrations uses it; the running code's version is
	 * SHAPED_CART_VERSION. Autoloaded: it's read on every request.
	 */
	const DB_VERSION_OPTION = 'shaped_cart_db_version';

	/**
	 * Version => update file (relative to includes/), in ascending order. An
	 * update file may return false to be retried on the next request.
	 */
	const UPDATES = array(
		'0.2.0' => 'updates/update-0.2.0.php',
		'1.0.0' => 'updates/update-1.0.0.php',
	);

	/**
	 * The only RenoCart version ever released. A site with RenoCart data but
	 * no ShapedCart version is treated as coming from it — deliberately not
	 * from reno_cart_current_version, which pre-release builds set as high as
	 * 0.2.2.
	 */
	const RENOCART_VERSION = '0.1.0';

	/**
	 * Run every update newer than this site's data version. When the
	 * site is current this costs one autoloaded option read.
	 */
	public static function run() {
		$installed = get_option( self::DB_VERSION_OPTION, false );

		if ( false === $installed ) {
			if ( ! self::has_renocart_data() ) {
				// Fresh install: no data to update.
				update_option( self::DB_VERSION_OPTION, SHAPED_CART_VERSION, true );
				return;
			}
			$installed = self::RENOCART_VERSION;
		}

		if ( version_compare( $installed, SHAPED_CART_VERSION, '>=' ) ) {
			return;
		}

		foreach ( self::UPDATES as $version => $file ) {
			if ( version_compare( $installed, $version, '>=' ) ) {
				continue;
			}

			$result = self::load( SHAPED_CART_DIR . 'includes/' . $file );

			if ( false === $result ) {
				// Leave the recorded version behind so this update runs again.
				return;
			}

			update_option( self::DB_VERSION_OPTION, $version, true );
			$installed = $version;
		}

		update_option( self::DB_VERSION_OPTION, SHAPED_CART_VERSION, true );
	}

	/**
	 * Include an update file in its own scope, so its variables can't clobber
	 * run()'s loop state ($installed, $version, …).
	 *
	 * @param string $path Absolute path to the update file.
	 * @return mixed The file's return value (1 if it returns nothing).
	 */
	private static function load( $path ) {
		return include $path;
	}

	/**
	 * Whether this site has data from RenoCart (≤ 0.1.x).
	 *
	 * @return bool
	 */
	private static function has_renocart_data() {
		return false !== get_option( 'reno_cart_settings', false )
			|| false !== get_option( 'reno_cart_first_activated_version', false );
	}
}
