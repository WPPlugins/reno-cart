<?php
/**
 * Canonical settings schema: every key ShapedCart persists, its type, default,
 * and (where relevant) its allowed values or numeric range.
 *
 * This is the single source of truth for both the REST sanitizer and the
 * `GET /settings` response the admin app renders its form from.
 *
 * Default text values are deliberately plain English literals, not `__()`
 * calls: `defaults()` runs during plugin activation (see Install::activate()),
 * which happens before `init` — translating there triggers WordPress's
 * "translation loaded too early" notice. They're seed data a merchant can
 * edit or translate themselves, not rendered UI copy.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Settings;

defined( 'ABSPATH' ) || exit;

/**
 * Field-type schema for the shaped_cart_settings option.
 */
class Settings_Schema {

	const ICON_KEYS = array( 'shaped', 'cart', 'cart_slim', 'cart_plus', 'cart_bars', 'bag', 'basket_handle', 'basket_lines' );

	const PAGE_KEYS = array( 'cart', 'checkout', 'thankyou', 'account', 'blog' );

	const DIMENSION_UNITS = array( 'px', '%', 'em', 'rem' );

	const DEVICE_KEYS = array( 'desktop', 'tablet', 'mobile' );

	/**
	 * Field definitions.
	 *
	 * Each entry: type (bool|int|string|inline_html|url|color|dimension|
	 * menu_ref|enum|enum_list), default, and for enum/enum_list an `enum`
	 * list of allowed values, or for int a `min`/`max` range.
	 *
	 * `inline_html` is one line of text that may carry strong/b/em/i tags,
	 * for labels the design shows partly bold. Stored as typed and escaped
	 * on output — see Settings_Repository::sanitize_inline_html().
	 *
	 * @return array<string, array<string, mixed>>
	 */
	public static function fields() {
		return array(
			// Master switch.
			'enabled'                 => array(
				'type'    => 'bool',
				'default' => true,
			),

			// Cart Drawer — Basic Settings.
			'cartOpen'                => array(
				'type'    => 'enum',
				'default' => 'side',
				'enum'    => array( 'side', 'modal' ),
			),
			'cartSide'                => array(
				'type'    => 'enum',
				'default' => 'right',
				'enum'    => array( 'left', 'right' ),
			),
			'hdrTitle'                => array(
				'type'    => 'string',
				'default' => 'Your cart',
			),
			'hdrShowCount'            => array(
				'type'    => 'bool',
				'default' => true,
			),
			'hdrShowIcon'             => array(
				'type'    => 'bool',
				'default' => true,
			),
			'autoOpen'                => array(
				'type'    => 'bool',
				'default' => true,
			),

			// Cart Drawer — Cart Items.
			'prodShowVariation'       => array(
				'type'    => 'bool',
				'default' => true,
			),
			'showRegular'             => array(
				'type'    => 'bool',
				'default' => true,
			),
			'prodSavings'             => array(
				'type'    => 'bool',
				'default' => true,
			),
			'savingsText'             => array(
				'type'    => 'string',
				'default' => 'Save {saving_percentage}',
			),
			'prodShowItemData'        => array(
				'type'    => 'bool',
				'default' => true,
			),
			'prodShowQty'             => array(
				'type'    => 'bool',
				'default' => true,
			),
			'prodLowStock'            => array(
				'type'    => 'bool',
				'default' => false,
			),
			'stockThreshold'          => array(
				'type'    => 'int',
				'default' => 3,
				'min'     => 1,
				'max'     => 1000,
			),
			'stockText'               => array(
				'type'    => 'string',
				'default' => 'Only {qty} Items left',
			),

			// Cart Drawer — Coupon Field.
			'couponEnable'            => array(
				'type'    => 'bool',
				'default' => true,
			),
			'couponState'             => array(
				'type'    => 'enum',
				'default' => 'collapsed',
				'enum'    => array( 'collapsed', 'expanded' ),
			),
			'couponLabel'             => array(
				'type'    => 'string',
				'default' => 'Got a discount code?',
			),
			'couponPlaceholder'       => array(
				'type'    => 'string',
				'default' => 'Enter code',
			),
			'couponButton'            => array(
				'type'    => 'string',
				'default' => 'Apply',
			),

			// Cart Drawer — Cart Summary.
			'showSubtotal'            => array(
				'type'    => 'bool',
				'default' => true,
			),
			'subtotalLabel'           => array(
				'type'    => 'string',
				'default' => 'Subtotal',
			),
			'showShipping'            => array(
				'type'    => 'bool',
				'default' => false,
			),
			'shippingLabel'           => array(
				'type'    => 'string',
				'default' => 'Shipping',
			),
			'showTotal'               => array(
				'type'    => 'bool',
				'default' => false,
			),
			'totalStyle'              => array(
				'type'    => 'enum',
				'default' => 'priceOnly',
				'enum'    => array( 'priceOnly', 'regularSale' ),
			),
			'totalLabel'              => array(
				'type'    => 'string',
				'default' => 'Total',
			),
			'sumNote'                 => array(
				'type'    => 'string',
				'default' => 'Shipping & taxes calculated at checkout',
			),

			// Cart Drawer — Checkout Section.
			'checkoutLabel'           => array(
				'type'    => 'string',
				'default' => 'Checkout',
			),
			'checkoutTotal'           => array(
				'type'    => 'bool',
				'default' => false,
			),
			'continueShopping'        => array(
				'type'    => 'bool',
				'default' => false,
			),
			'continueLabel'           => array(
				'type'    => 'string',
				'default' => 'Continue shopping',
			),
			'continueBehaviour'       => array(
				'type'    => 'enum',
				'default' => 'close',
				'enum'    => array( 'close', 'shop', 'url' ),
			),
			'continueUrl'             => array(
				'type'    => 'url',
				'default' => '',
			),
			'viewCartLink'            => array(
				'type'    => 'bool',
				'default' => false,
			),
			'viewCartLabel'           => array(
				'type'    => 'string',
				'default' => 'View cart',
			),

			// Cart Drawer — Empty State.
			'emptyHeading'            => array(
				'type'    => 'string',
				'default' => 'Your cart is empty',
			),
			'emptyMessage'            => array(
				'type'    => 'string',
				'default' => 'Browse the shop and add something you like.',
			),
			'emptyButton'             => array(
				'type'    => 'string',
				'default' => 'Start shopping',
			),

			// Cart Drawer — Layout & Colors.
			// 'dimension' fields store a full CSS length (e.g. "440px", "50%")
			// rather than a bare number, so the unit picked in the admin is
			// actually what's rendered — see Settings_Repository::sanitize_field().
			'cartWidth'               => array(
				'type'    => 'dimension',
				'default' => '440px',
				'units'   => array( 'px', '%' ),
				'min'     => 1,
				'max'     => 9999,
			),
			'cartWidthTablet'         => array(
				'type'    => 'dimension',
				'default' => '400px',
				'units'   => array( 'px', '%' ),
				'min'     => 1,
				'max'     => 9999,
			),
			'cartWidthMobile'         => array(
				'type'    => 'dimension',
				'default' => '360px',
				'units'   => array( 'px', '%' ),
				'min'     => 1,
				'max'     => 9999,
			),
			'cartBtnRadius'           => array(
				'type'    => 'dimension',
				'default' => '8px',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 0,
				'max'     => 999,
			),
			'hdrIconKey'              => array(
				'type'    => 'enum',
				'default' => 'shaped',
				'enum'    => self::ICON_KEYS,
			),
			'cartBg'                  => array(
				'type'    => 'color',
				'default' => '#ffffff',
			),
			'cartTextColor'           => array(
				'type'    => 'color',
				'default' => '#141618',
			),
			'cartTextMuted'           => array(
				'type'    => 'color',
				'default' => '#8c8f94',
			),
			'cartBorder'              => array(
				'type'    => 'color',
				'default' => '#eef0f2',
			),
			'cartFieldBorder'         => array(
				'type'    => 'color',
				'default' => '#e3e5e8',
			),
			'cartBtnBg'               => array(
				'type'    => 'color',
				'default' => '#1f7a5a',
			),
			'cartBtnColor'            => array(
				'type'    => 'color',
				'default' => '#ffffff',
			),
			'regularColor'            => array(
				'type'    => 'color',
				'default' => '#d94f2b',
			),
			'cartSaveColor'           => array(
				'type'    => 'color',
				'default' => '#2f8f4e',
			),

			// Triggers — Floating bubble.
			'bubbleEnable'            => array(
				'type'    => 'bool',
				'default' => true,
			),
			'bubblePosition'          => array(
				'type'    => 'enum',
				'default' => 'br',
				'enum'    => array( 'br', 'bl', 'mr', 'ml' ),
			),
			'bubbleOffsetX'           => array(
				'type'    => 'dimension',
				'default' => '24px',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 0,
				'max'     => 200,
			),
			'bubbleOffsetY'           => array(
				'type'    => 'dimension',
				'default' => '24px',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 0,
				'max'     => 200,
			),
			'bubbleShowCount'         => array(
				'type'    => 'bool',
				'default' => true,
			),
			'bubbleHideEmpty'         => array(
				'type'    => 'bool',
				'default' => false,
			),
			'bubbleHideOn'            => array(
				'type'    => 'enum_list',
				'default' => array( 'cart', 'checkout' ),
				'enum'    => self::PAGE_KEYS,
			),
			'bubbleVisibility'        => array(
				'type'    => 'enum_list',
				'default' => self::DEVICE_KEYS,
				'enum'    => self::DEVICE_KEYS,
			),
			'bubbleIcon'              => array(
				'type'    => 'enum',
				'default' => 'shaped',
				'enum'    => self::ICON_KEYS,
			),
			'bubbleSize'              => array(
				'type'    => 'dimension',
				'default' => '56px',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 24,
				'max'     => 96,
			),
			'bubbleRadius'            => array(
				'type'    => 'dimension',
				'default' => '50%',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 0,
				'max'     => 100,
			),
			'bubbleColor'             => array(
				'type'    => 'color',
				'default' => '#1f7a5a',
			),
			'bubbleIconColor'         => array(
				'type'    => 'color',
				'default' => '#ffffff',
			),
			'bubbleBadgeColor'        => array(
				'type'    => 'color',
				'default' => '#d94f2b',
			),
			'bubbleCountColor'        => array(
				'type'    => 'color',
				'default' => '#ffffff',
			),

			// Triggers — Menu cart.
			'menuEnable'              => array(
				'type'    => 'bool',
				'default' => false,
			),
			'menuShowCount'           => array(
				'type'    => 'bool',
				'default' => true,
			),
			'menuShowTotal'           => array(
				'type'    => 'bool',
				'default' => false,
			),
			'menuHideOn'              => array(
				'type'    => 'enum_list',
				'default' => array( 'checkout' ),
				'enum'    => self::PAGE_KEYS,
			),
			'menuAddTo'               => array(
				'type'    => 'menu_ref',
				'default' => '',
			),
			'menuIconKey'             => array(
				'type'    => 'enum',
				'default' => 'cart',
				'enum'    => self::ICON_KEYS,
			),
			'menuIconSize'            => array(
				'type'    => 'dimension',
				'default' => '20px',
				'units'   => self::DIMENSION_UNITS,
				'min'     => 12,
				'max'     => 100,
			),
			'menuTextColor'           => array(
				'type'    => 'color',
				'default' => '#1d2327',
			),
			'menuCountBg'             => array(
				'type'    => 'color',
				'default' => '#d94f2b',
			),
			'menuCountColor'          => array(
				'type'    => 'color',
				'default' => '#ffffff',
			),

			// Upsells — Free shipping bar. The goal itself isn't a setting: it
			// is the minimum order amount of the Free shipping method in
			// WooCommerce's own shipping settings — see Free_Shipping.
			'freeShippingEnable'      => array(
				'type'    => 'bool',
				'default' => false,
			),
			'freeShippingText'        => array(
				'type'    => 'inline_html',
				'default' => 'Spend <strong>{remaining_amount} more</strong> to get <strong>free shipping</strong>',
			),
			'freeShippingReachedText' => array(
				'type'    => 'inline_html',
				'default' => 'Free shipping unlocked',
			),
			'freeShippingPlacement'   => array(
				'type'    => 'enum',
				'default' => 'header',
				'enum'    => array( 'header', 'subtotal' ),
			),
			'freeShippingFill'        => array(
				'type'    => 'color',
				'default' => '#4a9d5b',
			),
			'freeShippingTrack'       => array(
				'type'    => 'color',
				'default' => '#dddddd',
			),
			'freeShippingHeight'      => array(
				'type'    => 'int',
				'default' => 8,
				'min'     => 2,
				'max'     => 24,
			),

			// Settings — Advanced.
			'deleteData'              => array(
				'type'    => 'bool',
				'default' => false,
			),
		);
	}

	/**
	 * Default value for every field, keyed by field name.
	 *
	 * @return array<string, mixed>
	 */
	public static function defaults() {
		$defaults = array();
		foreach ( self::fields() as $key => $field ) {
			$defaults[ $key ] = $field['default'];
		}
		return $defaults;
	}
}
