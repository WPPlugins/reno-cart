<?php
/**
 * Server-renders the cart drawer shell and its current contents on page
 * load, so the drawer exists (and shows the real cart) before any JS runs —
 * no flash of an empty cart, no layout shift when it opens.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

use Automattic\WooCommerce\StoreApi\Schemas\V1\CartItemSchema;
use Automattic\WooCommerce\StoreApi\Schemas\V1\CartSchema;
use Automattic\WooCommerce\StoreApi\Utilities\QuantityLimits;
use ShapedPlugin\ShapedCart\Cart_Savings;
use ShapedPlugin\ShapedCart\Free_Shipping;
use ShapedPlugin\ShapedCart\Icons;
use ShapedPlugin\ShapedCart\Settings\Settings_Repository;

defined( 'ABSPATH' ) || exit;

/**
 * Renders `.shaped-cart` — the drawer markup — into the storefront footer.
 */
class Drawer_Renderer {

	/**
	 * Settings repository.
	 *
	 * @var Settings_Repository
	 */
	private $settings;

	/**
	 * Whether a product was successfully added to the cart during this
	 * request. Set by `woocommerce_add_to_cart`, which WooCommerce fires
	 * on every successful add regardless of product type or whether the
	 * request was AJAX or a classic full-page form submission — used to
	 * auto-open the drawer for the classic (non-AJAX) case, where the same
	 * request that processes the add-to-cart form also renders this same
	 * page's footer, with no separate event for frontend JS to listen for.
	 * With auto-open off the drawer is marked `data-shaped-cart-just-added`
	 * instead, which Fly to cart plays from.
	 *
	 * @var bool
	 */
	private $added_to_cart = false;

	/**
	 * What separates words for the product name word limit: exactly what
	 * `\s` matches in JavaScript, so trim_words() and trimWords() in
	 * drawer.js cut a name in the same places.
	 *
	 * @var string
	 */
	const WORD_SPACE = '[\t\n\x0B\f\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]';

	/**
	 * Allowed HTML for WooCommerce-core-generated markup (price/subtotal
	 * formatters, product images) — additive on top of the 'post' context
	 * defaults, which alone drop `<bdi>` and the `srcset`/`sizes`/`decoding`
	 * image attributes this markup relies on.
	 *
	 * @return array<string, array<string, bool>>
	 */
	public static function html_allowlist() {
		$allowed = wp_kses_allowed_html( 'post' );

		$allowed['bdi'] = array( 'class' => true );
		foreach ( array( 'a', 'span', 'div', 'button', 'img' ) as $tag ) {
			$allowed[ $tag ]['class'] = true;
		}
		$allowed['span']['translate'] = true;
		$allowed['img']['srcset']     = true;
		$allowed['img']['sizes']      = true;
		$allowed['img']['decoding']   = true;

		return $allowed;
	}

	/**
	 * Constructor.
	 *
	 * @param Settings_Repository $settings Settings repository.
	 */
	public function __construct( Settings_Repository $settings ) {
		$this->settings = $settings;

		add_action( 'wp_footer', array( $this, 'render' ) );
		add_action( 'woocommerce_add_to_cart', array( $this, 'mark_added_to_cart' ) );
		add_action( 'template_redirect', array( $this, 'keep_cart_pages_out_of_shared_caches' ) );

		// Store API extension data must be registered once WooCommerce
		// Blocks has loaded, which may already have happened by now.
		if ( did_action( 'woocommerce_blocks_loaded' ) ) {
			$this->register_store_api_data();
		} else {
			add_action( 'woocommerce_blocks_loaded', array( $this, 'register_store_api_data' ) );
		}
	}

	/**
	 * The drawer and triggers print the visitor's cart into the page, so a
	 * page rendered for a non-empty cart must never be stored by a full-page
	 * cache (Breeze, Varnish, Cloudflare) and replayed to other visitors.
	 * WooCommerce itself only does this for the cart/checkout/account pages
	 * (and wherever its Mini-Cart block renders), which leaves product and
	 * shop pages exposed on classic themes.
	 *
	 * An empty cart with a coupon counts too: WooCommerce keeps an applied
	 * coupon after the last item is removed.
	 */
	public function keep_cart_pages_out_of_shared_caches() {
		$settings = $this->settings->get();

		if ( empty( $settings['enabled'] ) || ! function_exists( 'WC' ) || ! WC()->cart ) {
			return;
		}

		if ( WC()->cart->is_empty() && ! WC()->cart->get_applied_coupons() ) {
			return;
		}

		wc_maybe_define_constant( 'DONOTCACHEPAGE', true );

		add_filter( 'nocache_headers', array( $this, 'allow_bfcache_for_guests' ) );
		nocache_headers();
		remove_filter( 'nocache_headers', array( $this, 'allow_bfcache_for_guests' ) );
	}

	/**
	 * Drop `no-store` from the no-cache headers for logged-out visitors, as
	 * WooCommerce does on its own cart/checkout pages. `private, no-cache`
	 * already keeps shared caches from storing the page (and DONOTCACHEPAGE
	 * covers caching plugins); `no-store` would only stop the browser's
	 * back/forward cache, whose restores drawer.js resyncs on `pageshow`.
	 *
	 * @param array<string, string> $headers No-cache header names and values.
	 * @return array<string, string>
	 */
	public function allow_bfcache_for_guests( $headers ) {
		if ( is_user_logged_in() || empty( $headers['Cache-Control'] ) ) {
			return $headers;
		}

		$directives               = preg_split( '/\s*,\s*/', trim( $headers['Cache-Control'] ) );
		$headers['Cache-Control'] = implode( ', ', array_diff( $directives, array( 'no-store' ) ) );

		return $headers;
	}

	/**
	 * Add ShapedCart's own data to Store API responses (under
	 * `extensions['shaped-cart']`), so drawer.js can render it after a cart
	 * update the same way the server does on page load: the low-stock badge
	 * on every cart item, and free shipping progress on the cart.
	 */
	public function register_store_api_data() {
		if ( ! function_exists( 'woocommerce_store_api_register_endpoint_data' ) ) {
			return;
		}

		woocommerce_store_api_register_endpoint_data(
			array(
				'endpoint'        => CartItemSchema::IDENTIFIER,
				'namespace'       => 'shaped-cart',
				'data_callback'   => array( $this, 'store_api_item_data' ),
				'schema_callback' => array( $this, 'store_api_item_schema' ),
				'schema_type'     => ARRAY_A,
			)
		);

		woocommerce_store_api_register_endpoint_data(
			array(
				'endpoint'        => CartSchema::IDENTIFIER,
				'namespace'       => 'shaped-cart',
				'data_callback'   => array( $this, 'store_api_cart_data' ),
				'schema_callback' => array( $this, 'store_api_cart_schema' ),
				'schema_type'     => ARRAY_A,
			)
		);
	}

	/**
	 * Store API data for the cart: free shipping progress, in minor units
	 * like every other Store API amount, or null while the bar is off or has
	 * nothing to show (see Free_Shipping::progress()); and the cart's
	 * savings (Cart_Savings), in minor units, or null unless the Total row
	 * shows them.
	 *
	 * Only drawer.js reads it, so it is worked out only for drawer.js's own
	 * requests (the X-Shaped-Cart header). Every other Store API cart
	 * response — the Cart and Checkout blocks, the Mini-Cart — would pay for
	 * the zone, method and coupon lookups for nothing.
	 *
	 * Also `switched`: the old and new cart item keys of a variation swap made
	 * by this request (Variation_Switch), so drawer.js can find the line
	 * again, or null.
	 *
	 * @return array{free_shipping: array{threshold: int, remaining: int, percent: float, reached: bool}|null, savings: int|null, switched: array{from: string, to: string}|null}
	 */
	public function store_api_cart_data() {
		$data = array(
			'free_shipping' => null,
			'savings'       => null,
			'switched'      => Variation_Switch::switched(),
		);

		if ( empty( $_SERVER[ Item_Data_Context::HEADER ] ) ) {
			return $data;
		}

		$settings = $this->settings->get();
		$progress = ! empty( $settings['enabled'] ) && ! empty( $settings['freeShippingEnable'] ) ? Free_Shipping::progress() : null;

		if ( null !== $progress ) {
			$data['free_shipping'] = array(
				'threshold' => Free_Shipping::to_minor_units( $progress['threshold'] ),
				'remaining' => Free_Shipping::to_minor_units( $progress['remaining'] ),
				'percent'   => $progress['percent'],
				'reached'   => $progress['reached'],
			);
		}

		if ( ! empty( $settings['enabled'] ) && ! empty( $settings['showTotal'] ) && 'regularSale' === $settings['totalStyle'] ) {
			$data['savings'] = Free_Shipping::to_minor_units( Cart_Savings::amount() );
		}

		return $data;
	}

	/**
	 * Store API schema for store_api_cart_data().
	 *
	 * @return array
	 */
	public function store_api_cart_schema() {
		return array(
			'free_shipping' => array(
				'description' => __( 'Progress toward the free shipping minimum order amount, or null when the bar is hidden. Only filled in for ShapedCart\'s own drawer requests.', 'reno-cart' ),
				'type'        => array( 'object', 'null' ),
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
				'properties'  => array(
					'threshold' => array(
						'description' => __( 'Minimum order amount for free shipping, in minor units.', 'reno-cart' ),
						'type'        => 'integer',
					),
					'remaining' => array(
						'description' => __( 'Amount left to spend, in minor units.', 'reno-cart' ),
						'type'        => 'integer',
					),
					'percent'   => array(
						'description' => __( 'Progress toward the minimum, from 0 to 100.', 'reno-cart' ),
						'type'        => 'number',
					),
					'reached'   => array(
						'description' => __( 'Whether the cart qualifies for free shipping.', 'reno-cart' ),
						'type'        => 'boolean',
					),
				),
			),
			'savings'       => array(
				'description' => __( 'What the cart saves (sale prices and coupons), in minor units, or null unless the drawer\'s Total row shows it. Only filled in for ShapedCart\'s own drawer requests.', 'reno-cart' ),
				'type'        => array( 'integer', 'null' ),
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
			),
			'switched'      => array(
				'description' => __( 'The cart item keys of a variation swap made by this request, or null.', 'reno-cart' ),
				'type'        => array( 'object', 'null' ),
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
				'properties'  => array(
					'from' => array(
						'description' => __( 'The line\'s key before the swap.', 'reno-cart' ),
						'type'        => 'string',
					),
					'to'   => array(
						'description' => __( 'The line\'s key after it, which may be a line it merged into.', 'reno-cart' ),
						'type'        => 'string',
					),
				),
			),
		);
	}

	/**
	 * Store API data for one cart item.
	 *
	 * `variation_switch` is what the Qty badge Edit panel needs to change the
	 * line's variation (Variation_Switch::switch_data()), or null. Worked out
	 * only for drawer.js's own requests while that layout is on, like the
	 * free shipping data.
	 *
	 * @param array $cart_item Cart item data.
	 * @return array{stock_badge: string, permalink: string, variation_switch: array|null}
	 */
	public function store_api_item_data( $cart_item ) {
		$settings = $this->settings->get();
		$product  = isset( $cart_item['data'] ) ? $cart_item['data'] : null;

		if ( ! $product instanceof \WC_Product ) {
			return array(
				'stock_badge'      => '',
				'permalink'        => '',
				'tax_label'        => '',
				'variation_switch' => null,
			);
		}

		return array(
			'stock_badge'      => ! empty( $settings['enabled'] ) ? $this->stock_badge_text( $settings, $product ) : '',
			'permalink'        => $this->item_permalink( $product, $cart_item, isset( $cart_item['key'] ) ? (string) $cart_item['key'] : '' ),
			'tax_label'        => $this->line_tax_label( $product ),
			'variation_switch' => ! empty( $_SERVER[ Item_Data_Context::HEADER ] ) ? $this->variation_switch( $settings, $cart_item ) : null,
		);
	}

	/**
	 * The tax label WC_Cart::get_product_subtotal() adds after a line's
	 * price ("(incl. tax)" / "(ex. tax)"), or an empty string. The server
	 * render prints it inside that price; drawer.js adds it after the line
	 * total it works out from the Store API's prices.
	 *
	 * @param \WC_Product $product Line product.
	 * @return string
	 */
	private function line_tax_label( \WC_Product $product ) {
		$cart = WC()->cart;
		if ( ! $cart || ! $product->is_taxable() || $cart->get_subtotal_tax() <= 0 ) {
			return '';
		}
		if ( $cart->display_prices_including_tax() ) {
			return wc_prices_include_tax() ? '' : WC()->countries->inc_tax_or_vat();
		}
		return wc_prices_include_tax() ? WC()->countries->ex_tax_or_vat() : '';
	}

	/**
	 * Variation_Switch::switch_data() for a line, in the layout that has the
	 * Edit panel (Qty badge); null in every other layout.
	 *
	 * @param array $s         Effective settings.
	 * @param array $cart_item Cart item data.
	 * @return array|null
	 */
	private function variation_switch( array $s, array $cart_item ) {
		if ( empty( $s['enabled'] ) || 'qtybadge' !== $s['prodLayout'] ) {
			return null;
		}
		return Variation_Switch::switch_data( $cart_item );
	}

	/**
	 * Store API schema for store_api_item_data().
	 *
	 * @return array
	 */
	public function store_api_item_schema() {
		return array(
			'stock_badge'      => array(
				'description' => __( 'Low-stock badge text, or an empty string when none applies.', 'reno-cart' ),
				'type'        => 'string',
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
			),
			'permalink'        => array(
				'description' => __( 'Link for the item\'s image and title in the drawer, or an empty string when the product is hidden from the catalog.', 'reno-cart' ),
				'type'        => 'string',
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
			),
			'tax_label'        => array(
				'description' => __( 'The tax label WooCommerce prints after the item\'s price, or an empty string.', 'reno-cart' ),
				'type'        => 'string',
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
			),
			'variation_switch' => array(
				'description' => __( 'What the drawer needs to change the item\'s variation: its parent product and current attribute values. Null when the item can\'t switch, or outside ShapedCart\'s own drawer requests.', 'reno-cart' ),
				'type'        => array( 'object', 'null' ),
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
				'properties'  => array(
					'parent'     => array(
						'description' => __( 'Parent product ID.', 'reno-cart' ),
						'type'        => 'integer',
					),
					'attributes' => array(
						'description' => __( 'The variation attributes, with the item\'s current raw values.', 'reno-cart' ),
						'type'        => 'array',
						'items'       => array(
							'type'       => 'object',
							'properties' => array(
								'key'   => array(
									'description' => __( 'Attribute key, e.g. attribute_pa_color.', 'reno-cart' ),
									'type'        => 'string',
								),
								'name'  => array(
									'description' => __( 'Attribute label.', 'reno-cart' ),
									'type'        => 'string',
								),
								'value' => array(
									'description' => __( 'Current value: a term slug, or a custom value as stored.', 'reno-cart' ),
									'type'        => 'string',
								),
							),
						),
					),
				),
			),
		);
	}

	/**
	 * Record that a product was added to the cart during this request. See
	 * $added_to_cart.
	 */
	public function mark_added_to_cart() {
		$this->added_to_cart = true;
	}

	/**
	 * Output the drawer markup, unless the plugin is disabled or this isn't
	 * a normal storefront request.
	 */
	public function render() {
		if ( is_admin() || wp_doing_ajax() ) {
			return;
		}

		$settings = $this->settings->get();

		if ( empty( $settings['enabled'] ) || ! function_exists( 'WC' ) || ! WC()->cart ) {
			return;
		}

		$is_modal   = 'modal' === $settings['cartOpen'];
		$side_class = $is_modal ? 'shaped-cart--modal' : 'shaped-cart--' . ( 'left' === $settings['cartSide'] ? 'left' : 'right' );
		$auto_open  = ! empty( $settings['autoOpen'] ) && $this->added_to_cart;
		$just_added = empty( $settings['autoOpen'] ) && $this->added_to_cart;
		$is_empty   = WC()->cart->is_empty();

		// Classic and Midnight differ only in the colors their preset wrote;
		// Neo-brutal also changes structure (drawer.css, "Cart styles").
		$style_class = 'shaped-cart--style-' . $settings['cartStyle'];

		?>
		<div id="shaped-cart" class="shaped-cart <?php echo esc_attr( $side_class . ' ' . $style_class ); ?>" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="shaped-cart-heading" data-shaped-cart-hash="<?php echo esc_attr( WC()->cart->get_cart_hash() ); ?>" <?php echo $auto_open ? 'data-shaped-cart-auto-open="1"' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?> <?php echo $just_added ? 'data-shaped-cart-just-added="1"' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
			<div class="shaped-cart__overlay" data-shaped-cart-close="1"></div>
			<div class="shaped-cart__panel" role="document">
				<?php $this->render_header( $settings ); ?>
				<?php $this->render_free_shipping_bar( $settings, 'header' ); ?>
				<div class="shaped-cart__body shaped-cart__body--items" <?php echo $is_empty ? 'hidden' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
					<div class="shaped-cart__items-list shaped-cart__items-list--<?php echo esc_attr( $settings['prodLayout'] ); ?>"><?php $this->render_items( $settings ); ?></div>
					<?php $this->render_after_items(); ?>
				</div>
				<div class="shaped-cart__body shaped-cart__body--empty" <?php echo $is_empty ? '' : 'hidden'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
					<?php $this->render_empty( $settings ); ?>
				</div>
				<?php $this->render_footer( $settings, $is_empty ); ?>
			</div>
			<div class="shaped-cart__live screen-reader-text" aria-live="polite" role="status"></div>
		</div>
		<?php
	}

	/**
	 * Drawer header: heading, item count, close button.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_header( array $s ) {
		$count = WC()->cart->get_cart_contents_count();
		?>
		<header class="shaped-cart__header">
			<h2 id="shaped-cart-heading" class="shaped-cart__heading">
				<?php if ( ! empty( $s['hdrShowIcon'] ) && 'none' !== $s['hdrIconKey'] ) : ?>
					<?php echo Icons::svg( $s['hdrIconKey'], 'shaped-cart__heading-icon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning. ?>
				<?php endif; ?>
				<span><?php echo esc_html( $s['hdrTitle'] ); ?></span>
				<?php if ( ! empty( $s['hdrShowCount'] ) ) : ?>
					<span class="shaped-cart__count">(<span data-shaped-cart-count><?php echo esc_html( (string) $count ); ?></span>)</span>
				<?php endif; ?>
			</h2>
			<div class="shaped-cart__close" role="button" tabindex="0" data-shaped-cart-close="1" aria-label="<?php esc_attr_e( 'Close cart', 'reno-cart' ); ?>">
				<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"></path></svg>
			</div>
		</header>
		<?php
	}

	/**
	 * Cart item list.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_items( array $s ) {
		if ( WC()->cart->is_empty() ) {
			return;
		}

		echo '<ul class="shaped-cart__items">';
		foreach ( WC()->cart->get_cart() as $cart_item_key => $cart_item ) {
			$this->render_item( $s, $cart_item_key, $cart_item );
		}
		echo '</ul>';
	}

	/**
	 * The extension area below the item list.
	 *
	 * Other plugins print into it through the `shaped_cart_after_items`
	 * action. It sits inside the scrolling items body, so its content scrolls
	 * with the items and is hidden with them while the cart is empty, but
	 * outside the item list, which drawer.js rebuilds on every cart change:
	 * whatever was printed here stays in the page for the plugin that printed
	 * it to update. The area collapses while no child element is showing, so
	 * an unused hook, stray whitespace or a consumer's `hidden` element takes
	 * no space.
	 */
	private function render_after_items() {
		?>
		<div class="shaped-cart__after-items"><?php do_action( 'shaped_cart_after_items' ); ?></div>
		<?php
	}

	/**
	 * One cart line item.
	 *
	 * Prints the same slots, in the same order, as renderItem() in
	 * drawer.js, which rebuilds the list after every cart change; the parity
	 * spec (tests/e2e/parity.spec.js) holds the two to it. Every layout uses
	 * this one markup: the list wrapper's layout class decides with CSS which
	 * slots show and where.
	 *
	 * - media: image (linked like the title), corner remove ×, qty badge
	 * - body: title, details toggle, details (meta, item data), stock,
	 *   quantity control, qty text, links ("Edit · Remove")
	 * - price: regular and current line price, unit price, savings
	 * - side remove button
	 *
	 * @param array  $s             Effective settings.
	 * @param string $cart_item_key Cart item key.
	 * @param array  $cart_item     Cart item data.
	 */
	private function render_item( array $s, $cart_item_key, array $cart_item ) {
		$product = $cart_item['data'];
		if ( ! $product instanceof \WC_Product ) {
			return;
		}

		$quantity   = (int) $cart_item['quantity'];
		$limits     = self::qty_limits( $cart_item );
		$permalink  = $this->item_permalink( $product, $cart_item, $cart_item_key );
		$image_html = $product->get_image( 'large' === $s['prodLayout'] ? 'woocommerce_thumbnail' : 'thumbnail' );
		$switch     = $this->variation_switch( $s, $cart_item );

		printf(
			'<li class="shaped-cart__item" data-shaped-cart-key="%s" data-shaped-cart-qty="%d"%s>',
			esc_attr( $cart_item_key ),
			(int) $quantity,
			// The parent product, for the Edit panel's variation selects.
			$switch ? sprintf( ' data-shaped-cart-switch="%d"', (int) $switch['parent'] ) : '' // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- an integer in a fixed attribute.
		);

		echo '<div class="shaped-cart__item-media">';
		if ( $permalink ) {
			printf( '<a href="%s">%s</a>', esc_url( $permalink ), wp_kses( $image_html, self::html_allowlist() ) );
		} else {
			echo wp_kses( $image_html, self::html_allowlist() );
		}
		printf(
			'<button type="button" class="shaped-cart__item-remove" data-shaped-cart-remove aria-label="%s"><svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg></button>',
			esc_attr__( 'Remove item', 'reno-cart' )
		);
		// Shown by the Qty badge layout. That layout hides the quantity control until
		// Edit, so the badge itself tells screen readers the quantity.
		printf(
			'<span class="shaped-cart__item-qty-badge"><span class="screen-reader-text">%s</span> %d</span>',
			esc_html__( 'Quantity', 'reno-cart' ),
			(int) $quantity
		);
		echo '</div>';

		echo '<div class="shaped-cart__item-body">';

		$title = $product->is_type( 'variation' ) ? get_the_title( $product->get_parent_id() ) : $product->get_name();
		$title = html_entity_decode( $title, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		$shown = self::trim_words( $title, $s['prodNameWords'] );
		// The full name is the tooltip only when the word limit cut it.
		$title_attr = $shown !== $title ? sprintf( ' title="%s"', esc_attr( $title ) ) : '';

		if ( $permalink ) {
			printf( '<a class="shaped-cart__item-title" href="%s"%s>%s</a>', esc_url( $permalink ), $title_attr, esc_html( $shown ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- $title_attr is built from esc_attr() above.
		} else {
			printf( '<span class="shaped-cart__item-title"%s>%s</span>', $title_attr, esc_html( $shown ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- $title_attr is built from esc_attr() above.
		}

		$this->render_item_details( $s, $cart_item_key, $cart_item );
		$this->render_item_stock_badge( $s, $product );
		$this->render_item_controls( $s, $limits, $quantity, $cart_item_key );
		// The quantity as text, for layouts that show it without a control.
		printf( '<span class="shaped-cart__item-qty-text">%d</span>', (int) $quantity );
		$this->render_item_links( $s, $limits, null !== $switch );

		echo '</div>';

		$this->render_item_price( $s, $product, $quantity );

		printf(
			'side' === $s['prodLayout']
				? '<button type="button" class="shaped-cart__item-side-remove" data-shaped-cart-remove aria-label="%s"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"></path></svg></button>'
				: '<button type="button" class="shaped-cart__item-side-remove" data-shaped-cart-remove aria-label="%s"><svg width="16" height="16" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg></button>',
			esc_attr__( 'Remove item', 'reno-cart' )
		);

		echo '</li>';
	}

	/**
	 * Cut a product name to a number of words and add "…". The same rule as
	 * trimWords() in drawer.js: trim, split on runs of whitespace (as `\s`
	 * in JavaScript), keep the first $limit words joined by one space. Not
	 * wp_trim_words(), which counts characters in some locales; drawer.js
	 * couldn't match that.
	 *
	 * @param string $text  Plain-text name, entities decoded.
	 * @param int    $limit Words to keep; 0 keeps the whole name.
	 * @return string The name as given when it has $limit words or fewer.
	 */
	public static function trim_words( $text, $limit ) {
		$limit = (int) $limit;
		if ( $limit < 1 ) {
			return $text;
		}

		$space   = self::WORD_SPACE;
		$trimmed = preg_replace( '/^' . $space . '+|' . $space . '+$/u', '', $text );
		$words   = preg_split( '/' . $space . '+/u', (string) $trimmed, -1, PREG_SPLIT_NO_EMPTY );

		if ( ! is_array( $words ) || count( $words ) <= $limit ) {
			return $text;
		}

		return implode( ' ', array_slice( $words, 0, $limit ) ) . "\u{2026}";
	}

	/**
	 * Whether an item gets a quantity control: the setting is on and
	 * WooCommerce lets the line's quantity change (`editable`: false for
	 * "Sold individually", and other plugins can filter it). The Store API
	 * sends the same flag, so drawer.js uses the same rule.
	 *
	 * @param array $s      Effective settings.
	 * @param array $limits The line's limits, from qty_limits().
	 * @return bool
	 */
	private function has_qty_control( array $s, array $limits ) {
		return ! empty( $s['prodShowQty'] ) && $limits['editable'];
	}

	/**
	 * A line's quantity limits, from the WooCommerce call the Store API makes
	 * for an item's `quantity_limits`, so this render and drawer.js's agree.
	 *
	 * @param array $cart_item Cart item.
	 * @return array `minimum`, `maximum`, `multiple_of` (ints) and `editable`.
	 */
	private static function qty_limits( array $cart_item ) {
		if ( class_exists( QuantityLimits::class ) && method_exists( QuantityLimits::class, 'get_cart_item_quantity_limits' ) ) {
			$limits = ( new QuantityLimits() )->get_cart_item_quantity_limits( $cart_item );
		} else {
			$product = $cart_item['data'];
			$maximum = $product->get_max_purchase_quantity();
			$limits  = array(
				'minimum'     => 1,
				'maximum'     => $maximum > 0 ? $maximum : 9999,
				'multiple_of' => 1,
				'editable'    => ! $product->is_sold_individually(),
			);
		}
		$multiple_of = max( 1, (int) $limits['multiple_of'] );
		$minimum     = max( 1, (int) $limits['minimum'] );
		return array(
			'minimum'     => $minimum,
			'maximum'     => max( $minimum, (int) $limits['maximum'] ),
			'multiple_of' => $multiple_of,
			'editable'    => (bool) $limits['editable'],
		);
	}

	/**
	 * The quantities the dropdown style offers: from the minimum in steps of
	 * `multiple_of`, ten of them or up to the current quantity, capped at the
	 * maximum. The current quantity is always listed, even when stock has
	 * dropped below it. drawer.js's qtyOptions() matches it.
	 *
	 * @param array $limits   The line's limits, from qty_limits().
	 * @param int   $quantity Current quantity.
	 * @return int[]
	 */
	private static function qty_options( array $limits, $quantity ) {
		$step    = $limits['multiple_of'];
		$top     = min( $limits['maximum'], max( $limits['minimum'] + 9 * $step, $quantity ) );
		$options = array();
		for ( $value = $limits['minimum']; $value <= $top; $value += $step ) {
			$options[] = $value;
		}
		if ( ! in_array( $quantity, $options, true ) ) {
			$options[] = $quantity;
			sort( $options );
		}
		return $options;
	}

	/**
	 * The item's details, its variation attributes and custom data, in one
	 * wrapper. With "Collapse item details" on, a toggle comes first and
	 * the wrapper starts hidden; drawer.js keeps the ones a shopper opened
	 * open across rebuilds.
	 *
	 * @param array  $s             Effective settings.
	 * @param string $cart_item_key Cart item key.
	 * @param array  $cart_item     Cart item data.
	 */
	private function render_item_details( array $s, $cart_item_key, array $cart_item ) {
		$meta = '';
		if ( ! empty( $s['prodShowVariation'] ) && ! empty( $cart_item['variation'] ) ) {
			$meta = $this->format_variation_attributes( $cart_item );
		}

		$item_data = ! empty( $s['prodShowItemData'] ) ? $this->format_item_data( $cart_item ) : '';

		if ( '' === $meta && '' === $item_data ) {
			return;
		}

		$collapse = ! empty( $s['prodCollapseDetails'] );
		$id       = 'shaped-cart-details-' . $cart_item_key;

		if ( $collapse ) {
			printf(
				'<button type="button" class="shaped-cart__item-details-toggle" data-shaped-cart-details aria-expanded="false" aria-controls="%1$s">%2$s<span aria-hidden="true"> %3$s</span></button>',
				esc_attr( $id ),
				esc_html__( 'Details', 'reno-cart' ),
				"\u{25BE}"
			);
			printf( '<div class="shaped-cart__item-details" id="%s" hidden>', esc_attr( $id ) );
		} else {
			echo '<div class="shaped-cart__item-details">';
		}

		if ( '' !== $meta ) {
			echo wp_kses( '<div class="shaped-cart__item-meta">' . $meta . '</div>', self::html_allowlist() );
		}

		if ( '' !== $item_data ) {
			echo wp_kses( '<div class="shaped-cart__item-data">' . $item_data . '</div>', self::item_data_allowlist() );
		}

		echo '</div>';
	}

	/**
	 * The text links under an item, shown by the Qty badge layout ("Edit ·
	 * Remove") and the Editorial layout ("Remove"). "Edit" opens the panel
	 * drawer.js builds around the quantity control and the variation selects,
	 * so it and its separator are left out when the item has neither
	 * (decision D2).
	 *
	 * @param array $s          Effective settings.
	 * @param array $limits     The line's limits, from qty_limits().
	 * @param bool  $can_switch Whether the line can change its variation.
	 */
	private function render_item_links( array $s, array $limits, $can_switch ) {
		echo '<div class="shaped-cart__item-links">';
		if ( $can_switch || $this->has_qty_control( $s, $limits ) ) {
			printf(
				'<button type="button" class="shaped-cart__item-edit" data-shaped-cart-edit aria-expanded="false">%s</button><span class="shaped-cart__item-links-sep" aria-hidden="true">&middot;</span>',
				esc_html__( 'Edit', 'reno-cart' )
			);
		}
		printf( '<button type="button" class="shaped-cart__item-link-remove" data-shaped-cart-remove>%s</button>', esc_html__( 'Remove', 'reno-cart' ) );
		echo '</div>';
	}

	/**
	 * The link for an item's image and title, by WooCommerce's own mini-cart
	 * rule: the product page (a variation's with the shopper's choices, "Any"
	 * attributes included), '' when the product is hidden from the catalog,
	 * and through the woocommerce_cart_item_permalink filter other plugins
	 * use. drawer.js gets the same value from the Store API item data
	 * (store_api_item_data()).
	 *
	 * @param \WC_Product $product       Cart item product.
	 * @param array       $cart_item     Cart item data.
	 * @param string      $cart_item_key Cart item key.
	 * @return string
	 */
	private function item_permalink( \WC_Product $product, array $cart_item, $cart_item_key ) {
		return (string) apply_filters( 'woocommerce_cart_item_permalink', $product->is_visible() ? $product->get_permalink( $cart_item ) : '', $cart_item, $cart_item_key );
	}

	/**
	 * Format a cart item's selected variation attributes as one row per
	 * attribute, "Label: Value", styled like the item data rows (label in
	 * the text color, value muted).
	 *
	 * Deliberately not wc_get_formatted_cart_item_data(): that core helper
	 * silently drops any attribute whose value already appears in the
	 * variation's auto-generated title (e.g. "Product 1 - Black"), which is
	 * how WooCommerce names variations by default — so with the title
	 * rendered from the parent product name instead (see render_item()),
	 * every attribute needs to actually show here regardless.
	 *
	 * @param array $cart_item Cart item data.
	 * @return string
	 */
	private function format_variation_attributes( array $cart_item ) {
		if ( ! $cart_item['data']->is_type( 'variation' ) || ! is_array( $cart_item['variation'] ) ) {
			return '';
		}

		$parts = array();

		foreach ( $cart_item['variation'] as $name => $value ) {
			$taxonomy = wc_attribute_taxonomy_name( str_replace( 'attribute_pa_', '', urldecode( $name ) ) );

			if ( taxonomy_exists( $taxonomy ) ) {
				$term = get_term_by( 'slug', $value, $taxonomy );
				if ( $term && ! is_wp_error( $term ) ) {
					$value = $term->name;
				}
				$label = wc_attribute_label( $taxonomy );
			} else {
				$value = apply_filters( 'woocommerce_variation_option_name', $value, null, $taxonomy, $cart_item['data'] );
				$label = wc_attribute_label( str_replace( 'attribute_', '', $name ), $cart_item['data'] );
			}

			if ( '' === $value ) {
				continue;
			}

			$parts[] = '<div class="shaped-cart__item-meta-row"><span class="shaped-cart__item-meta-key">' . esc_html( $label ) . ':</span> <span class="shaped-cart__item-meta-value">' . esc_html( $value ) . '</span></div>';
		}

		return implode( '', $parts );
	}

	/**
	 * Format a cart item's custom data (personalisations, gift messages,
	 * product add-ons) as one "Key: Value" row per entry.
	 *
	 * Mirrors the Store API's `item_data` field (CartItemSchema::get_item_data())
	 * so the server render matches what drawer.js renders after a cart
	 * update: the `woocommerce_get_item_data` filter starts from an empty
	 * array, so variation attributes are never included here (they're
	 * handled by format_variation_attributes()). Entries flagged `hidden`
	 * (or the blocks-only `__experimental_woocommerce_blocks_hidden`) and
	 * entries with non-scalar values are skipped; `key` falls back to
	 * `name` and `display` falls back to `value`, as in WooCommerce core.
	 *
	 * @param array $cart_item Cart item data.
	 * @return string
	 */
	private function format_item_data( array $cart_item ) {
		$item_data = Item_Data_Context::run(
			function () use ( $cart_item ) {
				return apply_filters( 'woocommerce_get_item_data', array(), $cart_item );
			}
		);
		if ( ! is_array( $item_data ) ) {
			return '';
		}

		$allowed = self::item_data_allowlist();
		$rows    = array();

		foreach ( $item_data as $data ) {
			if ( ! is_array( $data ) || ! empty( $data['hidden'] ) || ! empty( $data['__experimental_woocommerce_blocks_hidden'] ) ) {
				continue;
			}

			foreach ( $data as $data_value ) {
				if ( ! is_scalar( $data_value ) ) {
					continue 2;
				}
			}

			$key     = ! empty( $data['key'] ) ? (string) $data['key'] : ( isset( $data['name'] ) ? (string) $data['name'] : '' );
			$display = ! empty( $data['display'] ) ? (string) $data['display'] : ( isset( $data['value'] ) ? (string) $data['value'] : '' );

			if ( '' === trim( wp_strip_all_tags( $display ) ) ) {
				continue;
			}

			$row = '<div class="shaped-cart__item-data-row">';
			if ( '' !== $key ) {
				$row .= '<span class="shaped-cart__item-data-key">' . wp_kses( $key, $allowed ) . ':</span> ';
			}
			$row .= '<span class="shaped-cart__item-data-value">' . wp_kses( $display, $allowed ) . '</span>';
			$row .= '</div>';

			$rows[] = $row;
		}

		return implode( '', $rows );
	}

	/**
	 * Tags/attributes allowed in cart item data output.
	 *
	 * The same set the WooCommerce Cart/Mini-Cart blocks sanitize item data
	 * down to (ProductDetails component), so a link or bold text added by an
	 * add-on plugin renders the same here as in the blocks, plus `div` for
	 * ShapedCart's own row wrappers.
	 *
	 * @return array
	 */
	private static function item_data_allowlist() {
		$attrs = array(
			'target'   => true,
			'href'     => true,
			'rel'      => true,
			'name'     => true,
			'download' => true,
			'class'    => true,
			'title'    => true,
		);

		$allowed = array( 'div' => array( 'class' => true ) );
		foreach ( array( 'a', 'b', 'em', 'i', 'strong', 'br', 'abbr', 'span' ) as $tag ) {
			$allowed[ $tag ] = $attrs;
		}

		return $allowed;
	}

	/**
	 * Price + savings row for one item.
	 *
	 * @param array       $s        Effective settings.
	 * @param \WC_Product $product  Product.
	 * @param int         $quantity Line quantity.
	 */
	private function render_item_price( array $s, \WC_Product $product, $quantity ) {
		echo '<div class="shaped-cart__item-price">';
		echo '<div class="shaped-cart__item-price-row">';

		$regular_args = array(
			'qty'   => $quantity,
			'price' => $product->get_regular_price(),
		);

		if ( ! empty( $s['showRegular'] ) && $product->is_on_sale() && '' !== $product->get_regular_price() ) {
			echo wp_kses( '<span class="shaped-cart__item-price-regular">' . wc_price( wc_get_price_to_display( $product, $regular_args ) ) . '</span>', self::html_allowlist() );
		}

		echo wp_kses( '<span class="shaped-cart__item-price-current">' . WC()->cart->get_product_subtotal( $product, $quantity ) . '</span>', self::html_allowlist() );

		echo '</div>';

		// "× $24.00 =", for layouts that show the line as an equation.
		echo wp_kses( '<span class="shaped-cart__item-unit">&times; ' . WC()->cart->get_product_price( $product ) . ' =</span>', self::html_allowlist() );

		if ( ! empty( $s['prodSavings'] ) && $product->is_on_sale() ) {
			$regular = (float) wc_get_price_to_display( $product, $regular_args );
			$sale    = (float) wc_get_price_to_display(
				$product,
				array(
					'qty'   => $quantity,
					'price' => $product->get_sale_price(),
				)
			);

			if ( $regular > 0 && $sale < $regular ) {
				$percentage = (string) round( ( ( $regular - $sale ) / $regular ) * 100 );
				$amount     = wp_strip_all_tags( wc_price( $regular - $sale ) );
				$text       = str_replace(
					array( '{saving_percentage}', '{saving_amount}' ),
					array( $percentage . '%', $amount ),
					$s['savingsText']
				);
				echo '<span class="shaped-cart__item-savings">' . esc_html( $text ) . '</span>';
			}
		}

		echo '</div>';
	}

	/**
	 * Low-stock badge for one item, when the product tracks stock and is at
	 * or below the configured threshold.
	 *
	 * @param array       $s       Effective settings.
	 * @param \WC_Product $product Product.
	 */
	private function render_item_stock_badge( array $s, \WC_Product $product ) {
		$text = $this->stock_badge_text( $s, $product );
		if ( '' === $text ) {
			return;
		}

		echo '<div class="shaped-cart__item-stock">' . esc_html( $text ) . '</div>';
	}

	/**
	 * Low-stock badge text for one product, or '' when none applies. Shared
	 * by the page render and the Store API data drawer.js renders from.
	 *
	 * @param array       $s       Effective settings.
	 * @param \WC_Product $product Cart item product.
	 * @return string
	 */
	private function stock_badge_text( array $s, \WC_Product $product ) {
		if ( empty( $s['prodLowStock'] ) || ! $product->managing_stock() ) {
			return '';
		}

		$stock = $product->get_stock_quantity();
		if ( null === $stock || $stock <= 0 || $stock > (int) $s['stockThreshold'] ) {
			return '';
		}

		return str_replace( '{qty}', (string) $stock, $s['stockText'] );
	}

	/**
	 * The item's quantity control, unless has_qty_control() says it has none.
	 *
	 * @param array  $s        Effective settings.
	 * @param array  $limits   The line's limits, from qty_limits().
	 * @param int    $quantity Current quantity.
	 * @param string $key      Cart item key.
	 */
	private function render_item_controls( array $s, array $limits, $quantity, $key ) {
		if ( ! $this->has_qty_control( $s, $limits ) ) {
			return;
		}

		echo '<div class="shaped-cart__item-controls">';
		$this->render_qty_control( $s['qtyStyle'], $limits, $quantity, $key );
		echo '</div>';
	}

	/**
	 * The quantity control in one style: the same markup as renderQty() in
	 * drawer.js. The steppers share one markup and the
	 * `shaped-cart__qty--{style}` modifier decides their look. Dropdown is a
	 * select; Badge expand is a chip that opens a stepper printed hidden. The
	 * data attributes are what drawer.js's handlers act on.
	 *
	 * @param string $style    Quantity style (Settings_Schema qtyStyle).
	 * @param array  $limits   The line's limits, from qty_limits().
	 * @param int    $quantity Current quantity.
	 * @param string $key      Cart item key.
	 */
	private function render_qty_control( $style, array $limits, $quantity, $key ) {
		if ( 'dropdown' === $style ) {
			printf( '<div class="shaped-cart__qty shaped-cart__qty--dropdown"><select class="shaped-cart__qty-select" aria-label="%s">', esc_attr__( 'Quantity', 'reno-cart' ) );
			foreach ( self::qty_options( $limits, $quantity ) as $value ) {
				printf(
					'<option value="%1$d"%2$s>%3$s</option>',
					(int) $value,
					$value === $quantity ? ' selected' : '',
					/* translators: %d: a quantity, e.g. 2. */
					esc_html( sprintf( __( 'Qty: %d', 'reno-cart' ), $value ) )
				);
			}
			echo '</select></div>';
			return;
		}

		if ( 'badge' === $style ) {
			$stepper_id = 'shaped-cart-qty-' . $key;
			echo '<div class="shaped-cart__qty shaped-cart__qty--badge">';
			printf(
				'<button type="button" class="shaped-cart__qty-chip" data-shaped-cart-qty-expand aria-expanded="false" aria-controls="%1$s"><span class="screen-reader-text">%2$s</span> <span aria-hidden="true">&times;</span>%3$d</button>',
				esc_attr( $stepper_id ),
				esc_html__( 'Change quantity', 'reno-cart' ),
				(int) $quantity
			);
			$this->render_qty_stepper( 'shaped-cart__qty-stepper', $limits, $quantity, $stepper_id );
			echo '</div>';
			return;
		}

		$this->render_qty_stepper( 'shaped-cart__qty shaped-cart__qty--' . $style, $limits, $quantity, '' );
	}

	/**
	 * The − / number / + stepper. − is disabled at the minimum and + at the
	 * maximum; the number field carries the same limits.
	 *
	 * @param string $class_name Wrapper classes.
	 * @param array  $limits     The line's limits, from qty_limits().
	 * @param int    $quantity   Current quantity.
	 * @param string $id         Wrapper id, '' for none. With one, the stepper starts hidden (Badge expand).
	 */
	private function render_qty_stepper( $class_name, array $limits, $quantity, $id ) {
		printf(
			'<div class="%1$s" role="group" aria-label="%2$s"%3$s>',
			esc_attr( $class_name ),
			esc_attr__( 'Quantity', 'reno-cart' ),
			$id ? ' id="' . esc_attr( $id ) . '" hidden' : '' // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from esc_attr() and a fixed literal.
		);
		printf(
			'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-decrease aria-label="%1$s"%2$s>&minus;</button>',
			esc_attr__( 'Decrease quantity', 'reno-cart' ),
			$quantity - $limits['multiple_of'] < $limits['minimum'] ? ' disabled' : ''
		);
		printf(
			'<input type="number" inputmode="numeric" class="shaped-cart__qty-input" min="%1$d" max="%2$d" step="%3$d" value="%4$d" aria-label="%5$s">',
			(int) $limits['minimum'],
			(int) $limits['maximum'],
			(int) $limits['multiple_of'],
			(int) $quantity,
			esc_attr__( 'Quantity', 'reno-cart' )
		);
		printf(
			'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-increase aria-label="%1$s"%2$s>+</button>',
			esc_attr__( 'Increase quantity', 'reno-cart' ),
			$quantity + $limits['multiple_of'] > $limits['maximum'] ? ' disabled' : ''
		);
		echo '</div>';
	}

	/**
	 * Empty-cart state.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_empty( array $s ) {
		?>
		<div class="shaped-cart__empty">
			<span class="shaped-cart__empty-icon">
				<?php // With the heading icon set to None, the empty state still shows one: the brand icon, as in the design. ?>
				<?php echo Icons::svg( 'none' === $s['hdrIconKey'] ? 'shaped' : $s['hdrIconKey'], 'shaped-cart__empty-icon-svg' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning. ?>
			</span>
			<h3><?php echo esc_html( $s['emptyHeading'] ); ?></h3>
			<p><?php echo esc_html( $s['emptyMessage'] ); ?></p>
			<a class="shaped-cart__empty-button" href="<?php echo esc_url( wc_get_page_permalink( 'shop' ) ); ?>">
				<?php echo esc_html( $s['emptyButton'] ); ?>
			</a>
		</div>
		<?php
	}

	/**
	 * Coupon field, summary, and checkout actions. Hidden entirely while the
	 * cart is empty — there's nothing to check out or discount yet.
	 *
	 * @param array $s        Effective settings.
	 * @param bool  $is_empty Whether the cart is currently empty.
	 */
	private function render_footer( array $s, $is_empty ) {
		?>
		<footer class="shaped-cart__footer" <?php echo $is_empty ? 'hidden' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
			<?php
			if ( ! empty( $s['couponEnable'] ) ) {
				$this->render_coupon( $s );
			}
			?>

			<?php if ( ! empty( $s['showSubtotal'] ) ) : ?>
				<div class="shaped-cart__row shaped-cart__row--subtotal">
					<span><?php echo esc_html( $s['subtotalLabel'] ); ?></span>
					<span data-shaped-cart-subtotal><?php echo wp_kses( WC()->cart->get_cart_subtotal(), self::html_allowlist() ); ?></span>
				</div>
			<?php endif; ?>

			<?php // An emptied cart keeps its coupons; a cache that ignores no-cache headers would store their codes. ?>
			<?php foreach ( $is_empty ? array() : WC()->cart->get_coupons() as $code => $coupon ) : ?>
				<div class="shaped-cart__row shaped-cart__row--discount">
					<div class="shaped-cart__coupon-chip-wrap">
						<span class="shaped-cart__coupon-static-label"><?php esc_html_e( 'Coupon', 'reno-cart' ); ?></span>
						<span class="shaped-cart__coupon-chip">
							<span><?php echo esc_html( wc_format_coupon_code( $code ) ); ?></span>
							<button type="button" class="shaped-cart__coupon-remove" data-shaped-cart-remove-coupon="<?php echo esc_attr( $code ); ?>" aria-label="<?php esc_attr_e( 'Remove coupon', 'reno-cart' ); ?>">&times;</button>
						</span>
					</div>
					<span class="shaped-cart__discount-amount">&minus; <?php echo wp_kses( wc_price( WC()->cart->get_coupon_discount_amount( $code, ! WC()->cart->display_prices_including_tax() ) ), self::html_allowlist() ); ?></span>
				</div>
			<?php endforeach; ?>

			<?php if ( ! empty( $s['showShipping'] ) && WC()->cart->show_shipping() ) : ?>
				<div class="shaped-cart__row shaped-cart__row--shipping">
					<span><?php echo esc_html( $s['shippingLabel'] ); ?></span>
					<span data-shaped-cart-shipping><?php echo wp_kses( WC()->cart->get_cart_shipping_total(), self::html_allowlist() ); ?></span>
				</div>
			<?php endif; ?>

			<?php $this->render_free_shipping_bar( $s, 'subtotal' ); ?>

			<?php if ( ! empty( $s['showTotal'] ) ) : ?>
				<div class="shaped-cart__row shaped-cart__row--total">
					<span><?php echo esc_html( $s['totalLabel'] ); ?></span>
					<span class="shaped-cart__total-amounts">
						<span class="shaped-cart__item-price-current" data-shaped-cart-grand-total><?php echo wp_kses( WC()->cart->get_total(), self::html_allowlist() ); ?></span>
						<?php if ( 'regularSale' === $s['totalStyle'] ) : ?>
							<?php $savings = Cart_Savings::amount(); ?>
							<span class="shaped-cart__savings" data-shaped-cart-savings<?php echo $savings > 0 ? '' : ' hidden'; ?>><?php echo wp_kses( $savings > 0 ? self::savings_label_markup( $s['savingsLabel'], $savings ) : '', self::html_allowlist() ); ?></span>
						<?php endif; ?>
					</span>
				</div>
			<?php endif; ?>

			<?php if ( '' !== $s['sumNote'] ) : ?>
				<p class="shaped-cart__note"><?php echo esc_html( $s['sumNote'] ); ?></p>
			<?php endif; ?>

			<?php $this->render_checkout_actions( $s ); ?>
		</footer>
		<?php
	}

	/**
	 * Free shipping progress bar, when enabled and set to this placement:
	 * 'header' sits between the header and the items, 'subtotal' in the
	 * summary after the subtotal, discount and shipping rows.
	 *
	 * Printed even when there's nothing to show yet (hidden), so drawer.js
	 * can reveal it after a cart change without knowing where it belongs.
	 *
	 * @param array  $s         Effective settings.
	 * @param string $placement Where this call sits: 'header' or 'subtotal'.
	 */
	private function render_free_shipping_bar( array $s, $placement ) {
		if ( empty( $s['freeShippingEnable'] ) || $placement !== $s['freeShippingPlacement'] ) {
			return;
		}

		$progress = Free_Shipping::progress();
		$reached  = $progress && $progress['reached'];
		$percent  = $progress ? $progress['percent'] : 0;
		$classes  = 'shaped-cart__fsb shaped-cart__fsb--' . $placement . ( $reached ? ' is-reached' : '' );
		?>
		<div class="<?php echo esc_attr( $classes ); ?>" data-shaped-cart-fsb <?php echo $progress ? '' : 'hidden'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
			<div class="shaped-cart__fsb-label">
				<?php // The check shows only in the reached state (CSS), so drawer.js never has to add or remove it. ?>
				<span class="shaped-cart__fsb-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></span>
				<p class="shaped-cart__fsb-text" data-shaped-cart-fsb-text><?php echo wp_kses( $progress ? $this->free_shipping_text( $s, $progress ) : '', self::html_allowlist() ); ?></p>
			</div>
			<div class="shaped-cart__fsb-track" role="progressbar" aria-label="<?php esc_attr_e( 'Progress toward free shipping', 'reno-cart' ); ?>" aria-valuemin="0" aria-valuemax="100" aria-valuenow="<?php echo esc_attr( (string) round( $percent ) ); ?>">
				<span class="shaped-cart__fsb-fill" style="width: <?php echo esc_attr( (string) $percent ); ?>%"></span>
			</div>
		</div>
		<?php
	}

	/**
	 * The free shipping bar's label: the reached text, or the in-progress
	 * text with {remaining_amount} filled in as a price.
	 *
	 * The labels are `inline_html` settings, turned into markup (text
	 * escaped, emphasis tags kept) before the price goes in; the caller then
	 * passes the result through wp_kses() with html_allowlist(), which keeps
	 * both those tags and wc_price()'s markup.
	 *
	 * @param array $s        Effective settings.
	 * @param array $progress Free_Shipping::progress() result.
	 * @return string
	 */
	private function free_shipping_text( array $s, array $progress ) {
		if ( $progress['reached'] ) {
			return Settings_Repository::inline_html_markup( $s['freeShippingReachedText'] );
		}

		return str_replace( '{remaining_amount}', wc_price( $progress['remaining'] ), Settings_Repository::inline_html_markup( $s['freeShippingText'] ) );
	}

	/**
	 * The Total row's savings text: the label with each {saving_amount}
	 * filled in as a price, the amount after the label when it has no
	 * placeholder, or the amount alone for an empty label. The caller passes
	 * it through wp_kses() with html_allowlist(). savingsHtml() in drawer.js
	 * builds the same.
	 *
	 * @param string $label  The Savings Label setting.
	 * @param float  $amount Cart_Savings::amount().
	 * @return string
	 */
	private static function savings_label_markup( $label, $amount ) {
		$price = wc_price( $amount );
		$label = trim( $label );
		if ( '' === $label ) {
			return $price;
		}

		$parts = explode( '{saving_amount}', $label );
		if ( 1 === count( $parts ) ) {
			return esc_html( $label ) . ' ' . $price;
		}

		return implode( $price, array_map( 'esc_html', $parts ) );
	}

	/**
	 * Collapsed/expanded coupon code field.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_coupon( array $s ) {
		$expanded = 'expanded' === $s['couponState'];
		?>
		<div class="shaped-cart__coupon <?php echo $expanded ? 'is-expanded' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>">
			<div class="shaped-cart__coupon-toggle" data-shaped-cart-coupon-toggle role="button" tabindex="0" aria-expanded="<?php echo $expanded ? 'true' : 'false'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>">
				<span><?php echo esc_html( $s['couponLabel'] ); ?></span>
				<span class="shaped-cart__coupon-caret" aria-hidden="true">
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
				</span>
			</div>
			<div class="shaped-cart__coupon-body">
				<div class="shaped-cart__coupon-form">
					<label class="screen-reader-text" for="shaped-cart-coupon-code"><?php echo esc_html( $s['couponLabel'] ); ?></label>
					<input type="text" id="shaped-cart-coupon-code" class="shaped-cart__coupon-input" placeholder="<?php echo esc_attr( $s['couponPlaceholder'] ); ?>" autocomplete="off">
					<button type="button" class="shaped-cart__coupon-apply" data-shaped-cart-apply-coupon>
						<?php echo esc_html( $s['couponButton'] ); ?>
					</button>
				</div>
			</div>
			<p class="shaped-cart__coupon-error" data-shaped-cart-coupon-error hidden></p>
		</div>
		<?php
	}

	/**
	 * Checkout / continue shopping / view cart buttons.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_checkout_actions( array $s ) {
		?>
		<div class="shaped-cart__actions">
			<a class="shaped-cart__checkout-btn" href="<?php echo esc_url( wc_get_checkout_url() ); ?>">
				<?php echo esc_html( $s['checkoutLabel'] ); ?>
				<?php if ( ! empty( $s['checkoutTotal'] ) ) : ?>
					&middot;&nbsp;<span data-shaped-cart-checkout-total><?php // The button is a flex box, which drops a plain space here. ?><?php echo wp_kses( WC()->cart->get_total(), self::html_allowlist() ); ?></span>
				<?php endif; ?>
			</a>
			<div class="shaped-cart__secondary-actions">
				<?php if ( ! empty( $s['continueShopping'] ) ) : ?>
					<?php echo wp_kses( $this->continue_shopping_markup( $s ), self::html_allowlist() ); ?>
				<?php endif; ?>
				<?php if ( ! empty( $s['viewCartLink'] ) ) : ?>
					<a class="shaped-cart__view-cart" href="<?php echo esc_url( wc_get_cart_url() ); ?>">
						<?php echo esc_html( $s['viewCartLabel'] ); ?>
					</a>
				<?php endif; ?>
			</div>
		</div>
		<?php
	}

	/**
	 * Build the "continue shopping" control markup for the configured
	 * behaviour (close the drawer, go to the shop page, or a custom URL).
	 *
	 * @param array $s Effective settings.
	 * @return string
	 */
	private function continue_shopping_markup( array $s ) {
		$label = esc_html( $s['continueLabel'] );

		if ( 'close' === $s['continueBehaviour'] ) {
			return '<a href="#" class="shaped-cart__continue" data-shaped-cart-close="1">' . $label . '</a>';
		}

		$url = 'url' === $s['continueBehaviour'] && '' !== $s['continueUrl']
			? $s['continueUrl']
			: wc_get_page_permalink( 'shop' );

		return '<a class="shaped-cart__continue" href="' . esc_url( $url ) . '">' . $label . '</a>';
	}
}
