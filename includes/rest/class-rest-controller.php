<?php
/**
 * Admin REST endpoints for reading and writing ShapedCart's settings.
 *
 * Authentication is WordPress's standard cookie + `X-WP-Nonce` REST auth
 * (validated by core before any callback here runs); each route additionally
 * gates on the `manage_woocommerce` capability.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Rest;

use ShapedPlugin\ShapedCart\Admin\Admin_Menu;
use ShapedPlugin\ShapedCart\Icons;
use ShapedPlugin\ShapedCart\Settings\Settings_Repository;
use ShapedPlugin\ShapedCart\Settings\Settings_Schema;

defined( 'ABSPATH' ) || exit;

/**
 * Registers routes under the shaped-cart/v1 namespace.
 */
class Rest_Controller {

	const NAMESPACE = 'shaped-cart/v1';

	/**
	 * Settings repository.
	 *
	 * @var Settings_Repository
	 */
	private $settings;

	/**
	 * Constructor.
	 *
	 * @param Settings_Repository $settings Settings repository.
	 */
	public function __construct( Settings_Repository $settings ) {
		$this->settings = $settings;
	}

	/**
	 * Hook route registration.
	 */
	public function register() {
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );
	}

	/**
	 * Register all routes.
	 */
	public function register_routes() {
		register_rest_route(
			self::NAMESPACE,
			'/settings',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_settings' ),
					'permission_callback' => array( $this, 'admin_permission' ),
				),
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_settings' ),
					'permission_callback' => array( $this, 'admin_permission' ),
				),
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/settings/reset',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'reset_settings' ),
				'permission_callback' => array( $this, 'admin_permission' ),
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/menus',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'list_menus' ),
				'permission_callback' => array( $this, 'admin_permission' ),
			)
		);
	}

	/**
	 * Capability gate for every route in this controller.
	 *
	 * @return bool
	 */
	public function admin_permission() {
		return current_user_can( Admin_Menu::CAPABILITY );
	}

	/**
	 * GET /settings — current values, defaults, and picker option lists the
	 * admin app needs to render its form (icons, page keys, device keys).
	 *
	 * @return \WP_REST_Response
	 */
	public function get_settings() {
		return rest_ensure_response(
			array(
				'values'   => $this->settings->get(),
				'defaults' => Settings_Schema::defaults(),
				'icons'    => Icons::for_schema(),
				'pages'    => array(
					array(
						'value' => 'cart',
						'label' => __( 'Cart', 'reno-cart' ),
					),
					array(
						'value' => 'checkout',
						'label' => __( 'Checkout', 'reno-cart' ),
					),
					array(
						'value' => 'thankyou',
						'label' => __( 'Thank you', 'reno-cart' ),
					),
					array(
						'value' => 'account',
						'label' => __( 'My account', 'reno-cart' ),
					),
					array(
						'value' => 'blog',
						'label' => __( 'Blog', 'reno-cart' ),
					),
				),
				'devices'  => array(
					array(
						'value' => 'desktop',
						'label' => __( 'Desktop', 'reno-cart' ),
					),
					array(
						'value' => 'tablet',
						'label' => __( 'Tablet', 'reno-cart' ),
					),
					array(
						'value' => 'mobile',
						'label' => __( 'Mobile', 'reno-cart' ),
					),
				),
			)
		);
	}

	/**
	 * POST /settings — validate, sanitize, and persist a partial settings
	 * update. Never trusts the request body: every value is re-validated
	 * against the schema regardless of what the admin app already checked
	 * client-side.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function update_settings( $request ) {
		$body = $request->get_json_params();

		if ( ! is_array( $body ) ) {
			return new \WP_Error(
				'shaped_cart_bad_request',
				__( 'Expected a JSON object of settings.', 'reno-cart' ),
				array( 'status' => 400 )
			);
		}

		$result = $this->settings->sanitize( $body );

		if ( ! empty( $result['errors'] ) ) {
			return new \WP_Error(
				'shaped_cart_invalid_settings',
				__( 'One or more settings values are invalid.', 'reno-cart' ),
				array(
					'status' => 400,
					'errors' => $result['errors'],
				)
			);
		}

		$saved = $this->settings->save( $result['values'] );

		return rest_ensure_response( array( 'values' => $saved ) );
	}

	/**
	 * POST /settings/reset — restore schema defaults.
	 *
	 * @return \WP_REST_Response
	 */
	public function reset_settings() {
		return rest_ensure_response( array( 'values' => $this->settings->reset() ) );
	}

	/**
	 * GET /menus — nav menus the "Add to Menu" select can target.
	 *
	 * @return \WP_REST_Response
	 */
	public function list_menus() {
		$menus = wp_get_nav_menus();
		$out   = array();

		foreach ( $menus as $menu ) {
			$out[] = array(
				'value' => (string) $menu->term_id,
				'label' => $menu->name,
			);
		}

		return rest_ensure_response( $out );
	}
}
