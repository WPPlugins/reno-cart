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
	 *
	 * @var bool
	 */
	private $added_to_cart = false;

	/**
	 * Allowed HTML for WooCommerce-core-generated markup (price/subtotal
	 * formatters, product images) — additive on top of the 'post' context
	 * defaults, which alone drop `<bdi>` and the `srcset`/`sizes`/`decoding`
	 * image attributes this markup relies on.
	 *
	 * @return array<string, array<string, bool>>
	 */
	private static function html_allowlist() {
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
	 */
	public function keep_cart_pages_out_of_shared_caches() {
		$settings = $this->settings->get();

		if ( empty( $settings['enabled'] ) || ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() ) {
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
	 * nothing to show (see Free_Shipping::progress()).
	 *
	 * Only drawer.js reads it, so it is worked out only for drawer.js's own
	 * requests (the X-Shaped-Cart header). Every other Store API cart
	 * response — the Cart and Checkout blocks, the Mini-Cart — would pay for
	 * the zone, method and coupon lookups for nothing.
	 *
	 * @return array{free_shipping: array{threshold: int, remaining: int, percent: float, reached: bool}|null}
	 */
	public function store_api_cart_data() {
		if ( empty( $_SERVER[ Item_Data_Context::HEADER ] ) ) {
			return array( 'free_shipping' => null );
		}

		$settings = $this->settings->get();
		$progress = ! empty( $settings['enabled'] ) && ! empty( $settings['freeShippingEnable'] ) ? Free_Shipping::progress() : null;

		if ( null === $progress ) {
			return array( 'free_shipping' => null );
		}

		return array(
			'free_shipping' => array(
				'threshold' => Free_Shipping::to_minor_units( $progress['threshold'] ),
				'remaining' => Free_Shipping::to_minor_units( $progress['remaining'] ),
				'percent'   => $progress['percent'],
				'reached'   => $progress['reached'],
			),
		);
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
		);
	}

	/**
	 * Store API data for one cart item.
	 *
	 * @param array $cart_item Cart item data.
	 * @return array{stock_badge: string}
	 */
	public function store_api_item_data( $cart_item ) {
		$settings = $this->settings->get();
		$product  = isset( $cart_item['data'] ) ? $cart_item['data'] : null;

		return array(
			'stock_badge' => ! empty( $settings['enabled'] ) && $product instanceof \WC_Product ? $this->stock_badge_text( $settings, $product ) : '',
		);
	}

	/**
	 * Store API schema for store_api_item_data().
	 *
	 * @return array
	 */
	public function store_api_item_schema() {
		return array(
			'stock_badge' => array(
				'description' => __( 'Low-stock badge text, or an empty string when none applies.', 'reno-cart' ),
				'type'        => 'string',
				'context'     => array( 'view', 'edit' ),
				'readonly'    => true,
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
		$is_empty   = WC()->cart->is_empty();

		?>
		<div id="shaped-cart" class="shaped-cart <?php echo esc_attr( $side_class ); ?>" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="shaped-cart-heading" data-shaped-cart-hash="<?php echo esc_attr( WC()->cart->get_cart_hash() ); ?>" <?php echo $auto_open ? 'data-shaped-cart-auto-open="1"' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
			<div class="shaped-cart__overlay" data-shaped-cart-close="1"></div>
			<div class="shaped-cart__panel" role="document">
				<?php $this->render_header( $settings ); ?>
				<?php $this->render_free_shipping_bar( $settings, 'header' ); ?>
				<div class="shaped-cart__body shaped-cart__body--items" <?php echo $is_empty ? 'hidden' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean, no dynamic data. ?>>
					<div class="shaped-cart__items-list"><?php $this->render_items( $settings ); ?></div>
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
				<?php if ( ! empty( $s['hdrShowIcon'] ) ) : ?>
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
		$permalink  = $product->is_visible() ? get_permalink( $product->get_id() ) : '';
		$image_html = $product->get_image( 'thumbnail' );

		printf(
			'<li class="shaped-cart__item" data-shaped-cart-key="%s" data-shaped-cart-qty="%d">',
			esc_attr( $cart_item_key ),
			(int) $quantity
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
		echo '</div>';

		echo '<div class="shaped-cart__item-body">';

		$title = $product->is_type( 'variation' ) ? get_the_title( $product->get_parent_id() ) : $product->get_name();

		if ( $permalink ) {
			printf( '<a class="shaped-cart__item-title" href="%s">%s</a>', esc_url( $permalink ), esc_html( $title ) );
		} else {
			printf( '<span class="shaped-cart__item-title">%s</span>', esc_html( $title ) );
		}

		if ( ! empty( $s['prodShowVariation'] ) && ! empty( $cart_item['variation'] ) ) {
			$meta = $this->format_variation_attributes( $cart_item );
			if ( '' !== $meta ) {
				echo wp_kses( '<div class="shaped-cart__item-meta">' . $meta . '</div>', self::html_allowlist() );
			}
		}

		if ( ! empty( $s['prodShowItemData'] ) ) {
			$item_data = $this->format_item_data( $cart_item );
			if ( '' !== $item_data ) {
				echo wp_kses( '<div class="shaped-cart__item-data">' . $item_data . '</div>', self::item_data_allowlist() );
			}
		}

		$this->render_item_stock_badge( $s, $product );
		$this->render_item_controls( $s, $product, $quantity );

		echo '</div>';

		$this->render_item_price( $s, $product, $quantity );

		echo '</li>';
	}

	/**
	 * Format a cart item's selected variation attributes as
	 * "Label: Value / Label: Value".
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

			$parts[] = esc_html( $label ) . ': ' . esc_html( $value );
		}

		return implode( ' / ', $parts );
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

		if ( ! empty( $s['showRegular'] ) && $product->is_on_sale() && '' !== $product->get_regular_price() ) {
			$regular_line = wc_get_price_to_display( $product, array( 'qty' => $quantity, 'price' => $product->get_regular_price() ) );
			echo wp_kses( '<span class="shaped-cart__item-price-regular">' . wc_price( $regular_line ) . '</span>', self::html_allowlist() );
		}

		echo wp_kses( '<span class="shaped-cart__item-price-current">' . WC()->cart->get_product_subtotal( $product, $quantity ) . '</span>', self::html_allowlist() );

		echo '</div>';

		if ( ! empty( $s['prodSavings'] ) && $product->is_on_sale() ) {
			$regular = (float) wc_get_price_to_display( $product, array( 'qty' => $quantity, 'price' => $product->get_regular_price() ) );
			$sale    = (float) wc_get_price_to_display( $product, array( 'qty' => $quantity, 'price' => $product->get_sale_price() ) );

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
	 * Quantity stepper for one item. Removal is the icon button on the
	 * thumbnail — see render_item().
	 *
	 * Nothing renders when the "Show quantity selector" setting is off, or
	 * the product is "Sold individually" (WooCommerce rejects any quantity
	 * above 1 for it anyway).
	 *
	 * @param array       $s        Effective settings.
	 * @param \WC_Product $product  Product.
	 * @param int         $quantity Current quantity.
	 */
	private function render_item_controls( array $s, \WC_Product $product, $quantity ) {
		if ( empty( $s['prodShowQty'] ) || $product->is_sold_individually() ) {
			return;
		}
		?>
		<div class="shaped-cart__item-controls">
			<div class="shaped-cart__qty" role="group" aria-label="<?php esc_attr_e( 'Quantity', 'reno-cart' ); ?>">
				<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-decrease aria-label="<?php esc_attr_e( 'Decrease quantity', 'reno-cart' ); ?>" <?php disabled( $quantity <= 1 ); ?>>&minus;</button>
				<input type="number" inputmode="numeric" min="1" class="shaped-cart__qty-input" value="<?php echo esc_attr( (string) $quantity ); ?>" aria-label="<?php esc_attr_e( 'Quantity', 'reno-cart' ); ?>">
				<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-increase aria-label="<?php esc_attr_e( 'Increase quantity', 'reno-cart' ); ?>">+</button>
			</div>
		</div>
		<?php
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
				<?php echo Icons::svg( $s['hdrIconKey'], 'shaped-cart__empty-icon-svg' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning. ?>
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
			<?php if ( ! empty( $s['couponEnable'] ) ) : $this->render_coupon( $s ); endif; ?>

			<?php if ( ! empty( $s['showSubtotal'] ) ) : ?>
				<div class="shaped-cart__row shaped-cart__row--subtotal">
					<span><?php echo esc_html( $s['subtotalLabel'] ); ?></span>
					<span data-shaped-cart-subtotal><?php echo wp_kses( WC()->cart->get_cart_subtotal(), self::html_allowlist() ); ?></span>
				</div>
			<?php endif; ?>

			<?php foreach ( WC()->cart->get_coupons() as $code => $coupon ) : ?>
				<div class="shaped-cart__row shaped-cart__row--discount">
					<div class="shaped-cart__coupon-chip-wrap">
						<span class="shaped-cart__coupon-static-label"><?php esc_html_e( 'Coupon', 'reno-cart' ); ?></span>
						<span class="shaped-cart__coupon-chip">
							<span><?php echo esc_html( wc_format_coupon_code( $code ) ); ?></span>
							<button type="button" class="shaped-cart__coupon-remove" data-shaped-cart-remove-coupon="<?php echo esc_attr( $code ); ?>" aria-label="<?php esc_attr_e( 'Remove coupon', 'reno-cart' ); ?>">&times;</button>
						</span>
					</div>
					<span class="shaped-cart__discount-amount">&minus; <?php echo wp_kses( wc_price( WC()->cart->get_coupon_discount_amount( $code ) ), self::html_allowlist() ); ?></span>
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
				<?php
				$total_discount     = (float) WC()->cart->get_discount_total() + (float) WC()->cart->get_discount_tax();
				$show_total_regular = 'regularSale' === $s['totalStyle'] && $total_discount > 0;
				?>
				<div class="shaped-cart__row shaped-cart__row--total">
					<span><?php echo esc_html( $s['totalLabel'] ); ?></span>
					<span class="shaped-cart__row-price">
						<?php if ( $show_total_regular ) : ?>
							<span class="shaped-cart__item-price-regular" data-shaped-cart-total-regular><?php echo wp_kses( wc_price( (float) WC()->cart->get_total( 'edit' ) + $total_discount ), self::html_allowlist() ); ?></span>
						<?php endif; ?>
						<span class="shaped-cart__item-price-current" data-shaped-cart-grand-total><?php echo wp_kses( WC()->cart->get_total(), self::html_allowlist() ); ?></span>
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
					&middot; <span data-shaped-cart-checkout-total><?php echo wp_kses( WC()->cart->get_total(), self::html_allowlist() ); ?></span>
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
