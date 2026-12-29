<?php
/**
 * Storefront cart triggers: the floating cart bubble and the menu cart
 * (shortcode + injected nav-menu item).
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Frontend;

use ShapedPlugin\ShapedCart\Free_Shipping;
use ShapedPlugin\ShapedCart\Icons;
use ShapedPlugin\ShapedCart\Settings\Settings_Repository;

defined( 'ABSPATH' ) || exit;

/**
 * Renders the floating bubble and menu cart triggers.
 */
class Triggers {

	/**
	 * Settings repository.
	 *
	 * @var Settings_Repository
	 */
	private $settings;

	/**
	 * Allowed HTML for WooCommerce-core-generated markup (price/subtotal
	 * formatters) — additive on top of the 'post' context defaults, which
	 * alone drop the `<bdi>` this markup relies on.
	 *
	 * @return array<string, array<string, bool>>
	 */
	private static function html_allowlist() {
		$allowed = wp_kses_allowed_html( 'post' );

		$allowed['bdi']               = array( 'class' => true );
		$allowed['span']['class']     = true;
		$allowed['span']['translate'] = true;

		return $allowed;
	}

	/**
	 * Constructor.
	 *
	 * @param Settings_Repository $settings Settings repository.
	 */
	public function __construct( Settings_Repository $settings ) {
		$this->settings = $settings;

		add_action( 'wp_footer', array( $this, 'render_bubble' ) );
		add_shortcode( 'shaped_cart_menu', array( $this, 'render_menu_cart_shortcode' ) );
		// Pre-rebrand (RenoCart) name. Kept permanently: it's saved in merchants'
		// post content, widgets and page-builder data, which is never rewritten.
		add_shortcode( 'reno_menu_cart', array( $this, 'render_menu_cart_shortcode' ) );
		add_filter( 'wp_nav_menu_items', array( $this, 'inject_menu_cart' ), 10, 2 );
	}

	/**
	 * Whether the current page is excluded by a "hide on" rule.
	 *
	 * @param array $hide_on Page-type keys the trigger should be hidden on.
	 * @return bool
	 */
	private function is_hidden_on_current_page( array $hide_on ) {
		$current = Page_Context::current();
		return '' !== $current && in_array( $current, $hide_on, true );
	}

	/**
	 * CSS classes that hide an element on devices not in $visibility.
	 *
	 * @param array $visibility Device keys the trigger should be visible on.
	 * @return string
	 */
	private function device_hide_classes( array $visibility ) {
		$classes = array();
		foreach ( array( 'desktop', 'tablet', 'mobile' ) as $device ) {
			if ( ! in_array( $device, $visibility, true ) ) {
				$classes[] = 'shaped-cart-hide-' . $device;
			}
		}
		return implode( ' ', $classes );
	}

	/**
	 * Output the floating cart trigger, in the chosen style.
	 *
	 * Every style keeps `#shaped-cart-bubble`, `data-shaped-cart-open` and
	 * the role/tabindex pair, so drawer.js opens, hides and counts them the
	 * same way. Live values carry the attributes drawer.js paints:
	 * `data-shaped-cart-count` (a bare number), `data-shaped-cart-items`
	 * ("2 items"), `data-shaped-cart-subtotal` / `-grand-total`, and
	 * `data-shaped-cart-thumbs` (Product stack), and the free shipping ring
	 * (`data-shaped-cart-ring`, `data-shaped-cart-tip`).
	 */
	public function render_bubble() {
		if ( is_admin() || wp_doing_ajax() ) {
			return;
		}

		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['bubbleEnable'] ) || ! function_exists( 'WC' ) || ! WC()->cart ) {
			return;
		}

		if ( $this->is_hidden_on_current_page( (array) $s['bubbleHideOn'] ) ) {
			return;
		}

		$style       = $s['bubbleStyle'];
		$count       = WC()->cart->get_cart_contents_count();
		$hide_empty  = ! empty( $s['bubbleHideEmpty'] ) && 0 === $count;
		$device_hide = $this->device_hide_classes( (array) $s['bubbleVisibility'] );

		$classes = array(
			'shaped-cart-bubble',
			'shaped-cart-bubble--' . $this->bubble_position( $style, $s['bubblePosition'] ),
			'shaped-cart-bubble--style-' . $style,
		);
		if ( 'circle' === $style && ! empty( $s['bubbleShowTotal'] ) ) {
			$classes[] = 'shaped-cart-bubble--with-total';
		}
		if ( '' !== $device_hide ) {
			$classes[] = $device_hide;
		}

		// Side tab and Bottom capsule show their own words ("Cart", "View
		// cart"), which then name the button: an aria-label would hide them
		// from screen readers and from voice control.
		$aria_label = in_array( $style, array( 'tab', 'capsule' ), true ) ? '' : sprintf( ' aria-label="%s"', esc_attr__( 'Open cart', 'reno-cart' ) );
		$ring       = $this->has_ring( $s );

		printf(
			'<div id="shaped-cart-bubble" class="%1$s" role="button" tabindex="0" data-shaped-cart-open="1" data-hide-empty="%2$s"%3$s%4$s style="display:%5$s">',
			esc_attr( implode( ' ', $classes ) ),
			esc_attr( ! empty( $s['bubbleHideEmpty'] ) ? '1' : '0' ),
			$aria_label, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built above from esc_attr__().
			$ring && ! empty( $s['freeShippingRingTip'] ) ? ' aria-describedby="shaped-cart-bubble-tip"' : '',
			$hide_empty ? 'none' : ''
		);

		if ( $ring ) {
			$this->render_ring( $s );
		}

		switch ( $style ) {
			case 'pill':
				$this->bubble_pill( $s, $count );
				break;
			case 'tab':
				$this->bubble_tab( $s, $count );
				break;
			case 'card':
				$this->bubble_card( $s, $count );
				break;
			case 'stack':
				$this->bubble_stack( $s );
				break;
			case 'capsule':
				$this->bubble_capsule( $s, $count );
				break;
			default:
				$this->bubble_circle( $s, $count );
		}

		echo '</div>';
	}

	/**
	 * The position modifier for a style. Side tab only sits on the middle of
	 * an edge, and Bottom capsule is always bottom center (`bc`), whatever
	 * position is saved.
	 *
	 * @param string $style    bubbleStyle.
	 * @param string $position bubblePosition.
	 * @return string
	 */
	private function bubble_position( $style, $position ) {
		if ( 'capsule' === $style ) {
			return 'bc';
		}
		if ( 'tab' === $style && ! in_array( $position, array( 'mr', 'ml' ), true ) ) {
			return 'bl' === $position ? 'ml' : 'mr';
		}
		return $position;
	}

	/**
	 * Whether the free shipping ring goes around the floating cart: the bar
	 * and its ring are on, and the style is the Classic circle without the
	 * total, the only one the ring fits.
	 *
	 * @param array $s Effective settings.
	 * @return bool
	 */
	private function has_ring( array $s ) {
		return ! empty( $s['freeShippingEnable'] ) && ! empty( $s['freeShippingRing'] ) && 'circle' === $s['bubbleStyle'] && empty( $s['bubbleShowTotal'] );
	}

	/**
	 * The free shipping ring, 3px outside the button with a 4px stroke,
	 * starting at 12 o'clock, and its tooltip. Printed hidden when there is
	 * no progress to show (Free_Shipping::progress() is null), so drawer.js
	 * can show both after a cart change. `pathLength` makes the dash offset
	 * the share left to go, whatever the button's size unit.
	 *
	 * @param array $s Effective settings.
	 */
	private function render_ring( array $s ) {
		$progress = Free_Shipping::progress();
		$percent  = $progress ? (float) $progress['percent'] : 0.0;
		$size     = (string) $s['bubbleSize'];
		// drawer.css sets the radius as calc(50% - 2px); this is for browsers
		// without the CSS `r` property.
		$radius = 'px' === substr( $size, -2 ) ? ( (float) $size + 10 ) / 2 : '47%';
		$hidden = $progress ? '' : ' hidden';
		?>
		<span class="shaped-cart-bubble__ring" data-shaped-cart-ring<?php echo $hidden; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean. ?>>
			<svg aria-hidden="true" focusable="false">
				<circle class="shaped-cart-bubble__ring-track" cx="50%" cy="50%" r="<?php echo esc_attr( (string) $radius ); ?>"></circle>
				<circle class="shaped-cart-bubble__ring-fill" cx="50%" cy="50%" r="<?php echo esc_attr( (string) $radius ); ?>" pathLength="100" stroke-dasharray="100" stroke-dashoffset="<?php echo esc_attr( (string) round( 100 - $percent, 2 ) ); ?>"></circle>
			</svg>
		</span>
		<?php if ( ! empty( $s['freeShippingRingTip'] ) ) : ?>
			<span id="shaped-cart-bubble-tip" class="shaped-cart-bubble__tip" role="tooltip" data-shaped-cart-tip<?php echo $hidden; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fixed literal string chosen by a boolean. ?>><?php echo esc_html( $progress ? $this->ring_tip_text( $s, $progress ) : '' ); ?></span>
			<?php
		endif;
	}

	/**
	 * The ring tooltip's plain text: the Reached Label once the goal is
	 * reached, otherwise the Tooltip Text with the amount left. Emphasis
	 * tags are dropped and the price is text, so a theme's price styles
	 * can't color it on the dark tooltip.
	 *
	 * @param array $s        Effective settings.
	 * @param array $progress Free_Shipping::progress() result.
	 * @return string Unescaped text.
	 */
	private function ring_tip_text( array $s, array $progress ) {
		$label = $progress['reached'] ? $s['freeShippingReachedText'] : $s['freeShippingRingTipText'];
		$text  = preg_replace( Settings_Repository::INLINE_TAG_PATTERN, '', (string) $label );

		if ( $progress['reached'] ) {
			return $text;
		}

		$amount = html_entity_decode( wp_strip_all_tags( wc_price( $progress['remaining'] ) ), ENT_QUOTES, get_bloginfo( 'charset' ) );

		return str_replace( '{remaining_amount}', $amount, $text );
	}

	/**
	 * Classic circle: the icon with a count badge, or the count in the middle
	 * when the icon is None. With the total it widens into a pill.
	 *
	 * @param array $s     Effective settings.
	 * @param int   $count Item count.
	 */
	private function bubble_circle( array $s, $count ) {
		$has_icon = 'none' !== $s['bubbleIcon'];

		echo Icons::svg( $s['bubbleIcon'], 'shaped-cart-bubble__icon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning.

		if ( ! $has_icon && ! empty( $s['bubbleShowCount'] ) ) {
			printf( '<span class="shaped-cart-bubble__count-center" data-shaped-cart-count>%s</span>', esc_html( (string) $count ) );
		}

		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $this->bubble_total( $s, 'shaped-cart-bubble__total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_total() runs wp_kses() before returning.
		}

		if ( $has_icon && ! empty( $s['bubbleShowCount'] ) ) {
			printf( '<span class="shaped-cart-bubble__count" data-shaped-cart-count>%s</span>', esc_html( (string) $count ) );
		}
	}

	/**
	 * Total pill: the icon, a divider, then "2 items" over the total.
	 *
	 * @param array $s     Effective settings.
	 * @param int   $count Item count.
	 */
	private function bubble_pill( array $s, $count ) {
		$icon = Icons::svg( $s['bubbleIcon'], 'shaped-cart-bubble__icon' );
		echo $icon; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning.

		if ( empty( $s['bubbleShowCount'] ) && empty( $s['bubbleShowTotal'] ) ) {
			return;
		}

		if ( '' !== $icon ) {
			echo '<span class="shaped-cart-bubble__divider" aria-hidden="true"></span>';
		}
		echo '<span class="shaped-cart-bubble__info">';
		if ( ! empty( $s['bubbleShowCount'] ) ) {
			echo $this->bubble_items( $count ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_items() escapes its text.
		}
		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $this->bubble_total( $s, 'shaped-cart-bubble__total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_total() runs wp_kses() before returning.
		}
		echo '</span>';
	}

	/**
	 * Side tab: a vertical tab flush to the screen edge, the icon over
	 * "Cart · 2 · {total}".
	 *
	 * @param array $s     Effective settings.
	 * @param int   $count Item count.
	 */
	private function bubble_tab( array $s, $count ) {
		$label = '' !== trim( $s['bubbleTabLabel'] ) ? $s['bubbleTabLabel'] : __( 'Cart', 'reno-cart' );
		// Real spaces around the dot: they space it as the design does, and
		// keep the words apart in the accessible name, which drops the dot.
		$sep = ' <span class="shaped-cart-bubble__sep" aria-hidden="true">&middot;</span> ';

		echo Icons::svg( $s['bubbleIcon'], 'shaped-cart-bubble__icon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning.
		echo '<span class="shaped-cart-bubble__tab-text">';
		printf( '<span class="shaped-cart-bubble__label">%s</span>', esc_html( $label ) );
		if ( ! empty( $s['bubbleShowCount'] ) ) {
			printf( '%1$s<span class="shaped-cart-bubble__tab-count" data-shaped-cart-count>%2$s</span>', $sep, esc_html( (string) $count ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- $sep is a literal.
		}
		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $sep . $this->bubble_total( $s, 'shaped-cart-bubble__total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- $sep is a literal; bubble_total() runs wp_kses() before returning.
		}
		echo '</span>';
	}

	/**
	 * Card: the icon and "2 items" on the button color, the total below on
	 * its own surface.
	 *
	 * @param array $s     Effective settings.
	 * @param int   $count Item count.
	 */
	private function bubble_card( array $s, $count ) {
		echo '<span class="shaped-cart-bubble__card-top">';
		echo Icons::svg( $s['bubbleIcon'], 'shaped-cart-bubble__icon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Icons::svg() sanitizes its return value via wp_kses() before returning.
		if ( ! empty( $s['bubbleShowCount'] ) ) {
			echo $this->bubble_items( $count ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_items() escapes its text.
		}
		echo '</span>';
		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $this->bubble_total( $s, 'shaped-cart-bubble__card-total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_total() runs wp_kses() before returning.
		}
	}

	/**
	 * Product stack: the cart lines' thumbnails (four, then "+N"), the total
	 * and a round arrow button. It shows no count: the thumbnails are it.
	 *
	 * @param array $s Effective settings.
	 */
	private function bubble_stack( array $s ) {
		printf( '<span class="shaped-cart-bubble__thumbs" data-shaped-cart-thumbs>%s</span>', $this->stack_thumbs() ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- stack_thumbs() escapes every value it prints.
		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $this->bubble_total( $s, 'shaped-cart-bubble__total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_total() runs wp_kses() before returning.
		}
		echo '<span class="shaped-cart-bubble__arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 12h12M13 7l5 5-5 5"></path></svg></span>';
	}

	/**
	 * Bottom capsule: "2 items · {total}" and a button with its label,
	 * centered at the bottom of the screen.
	 *
	 * @param array $s     Effective settings.
	 * @param int   $count Item count.
	 */
	private function bubble_capsule( array $s, $count ) {
		$label = '' !== trim( $s['bubbleCapLabel'] ) ? $s['bubbleCapLabel'] : __( 'View cart', 'reno-cart' );

		echo '<span class="shaped-cart-bubble__cap-text">';
		if ( ! empty( $s['bubbleShowCount'] ) ) {
			echo $this->bubble_items( $count ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_items() escapes its text.
			if ( ! empty( $s['bubbleShowTotal'] ) ) {
				echo ' <span class="shaped-cart-bubble__sep" aria-hidden="true">&middot;</span> ';
			}
		}
		if ( ! empty( $s['bubbleShowTotal'] ) ) {
			echo $this->bubble_total( $s, 'shaped-cart-bubble__cap-total' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- bubble_total() runs wp_kses() before returning.
		}
		// The space keeps the label apart from the total in the name.
		echo '</span> ';
		printf( '<span class="shaped-cart-bubble__cap-btn">%s</span>', esc_html( $label ) );
	}

	/**
	 * "2 items", which drawer.js repaints from the same plural strings.
	 *
	 * @param int $count Item count.
	 * @return string
	 */
	private function bubble_items( $count ) {
		return sprintf(
			'<span class="shaped-cart-bubble__items" data-shaped-cart-items>%s</span>',
			/* translators: %d: number of items in the cart. */
			esc_html( sprintf( _n( '%d item', '%d items', $count, 'reno-cart' ), $count ) )
		);
	}

	/**
	 * The cart amount the floating cart shows: the subtotal or the total
	 * (bubbleTotalType), marked so drawer.js repaints it on every change.
	 *
	 * @param array  $s         Effective settings.
	 * @param string $css_class Class for the element.
	 * @return string
	 */
	private function bubble_total( array $s, $css_class ) {
		$is_total = 'total' === $s['bubbleTotalType'];

		return wp_kses(
			sprintf(
				'<span class="%1$s" %2$s>%3$s</span>',
				esc_attr( $css_class ),
				$is_total ? 'data-shaped-cart-grand-total' : 'data-shaped-cart-subtotal',
				$is_total ? WC()->cart->get_total() : WC()->cart->get_cart_subtotal()
			),
			self::html_allowlist()
		);
	}

	/**
	 * Product stack thumbnails: the first four cart lines' images, at the
	 * size the Store API gives drawer.js (`woocommerce_thumbnail`), then
	 * "+N" for the rest of the lines.
	 *
	 * @return string
	 */
	private function stack_thumbs() {
		$items = array_values( WC()->cart->get_cart() );
		$html  = '';

		foreach ( array_slice( $items, 0, 4 ) as $item ) {
			$product = isset( $item['data'] ) ? $item['data'] : null;
			// The Store API's images[0]: the main image, else the first
			// gallery image.
			$image = $product ? current( array_filter( array_merge( array( $product->get_image_id() ), $product->get_gallery_image_ids() ) ) ) : 0;
			$src   = $image ? wp_get_attachment_image_url( $image, 'woocommerce_thumbnail' ) : '';
			if ( ! $src ) {
				$src = wc_placeholder_img_src( 'woocommerce_thumbnail' );
			}
			$html .= sprintf( '<img class="shaped-cart-bubble__thumb" src="%s" alt="" decoding="async">', esc_url( $src ) );
		}

		if ( count( $items ) > 4 ) {
			$html .= sprintf( '<span class="shaped-cart-bubble__more" dir="ltr">+%d</span>', count( $items ) - 4 );
		}

		return $html;
	}

	/**
	 * `[shaped_cart_menu]` (and legacy `[reno_menu_cart]`) shortcode output.
	 *
	 * @return string
	 */
	public function render_menu_cart_shortcode() {
		return $this->menu_cart_markup();
	}

	/**
	 * Append the menu cart trigger to the merchant-chosen nav menu.
	 *
	 * @param string   $items Existing menu items HTML.
	 * @param \stdClass $args  wp_nav_menu() args, including ->menu.
	 * @return string
	 */
	public function inject_menu_cart( $items, $args ) {
		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['menuEnable'] ) || '' === $s['menuAddTo'] ) {
			return $items;
		}

		$target = wp_get_nav_menu_object( $args->menu );
		if ( ! $target || (string) $target->term_id !== (string) $s['menuAddTo'] ) {
			return $items;
		}

		return $items . '<li class="menu-item shaped-cart-menu-item">' . $this->menu_cart_markup() . '</li>';
	}

	/**
	 * Shared markup for the menu cart trigger (icon + optional count/total).
	 *
	 * @return string
	 */
	private function menu_cart_markup() {
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return '';
		}

		$s = $this->settings->get();

		if ( empty( $s['enabled'] ) || empty( $s['menuEnable'] ) ) {
			return '';
		}

		if ( $this->is_hidden_on_current_page( (array) $s['menuHideOn'] ) ) {
			return '';
		}

		$count = WC()->cart->get_cart_contents_count();

		$html = '<a href="' . esc_url( wc_get_cart_url() ) . '" class="shaped-cart-menu-trigger" data-shaped-cart-open="1" aria-label="' . esc_attr__( 'Open cart', 'reno-cart' ) . '">';

		$html .= '<span class="shaped-cart-menu-trigger__icon-wrap">';
		$html .= Icons::svg( $s['menuIconKey'], 'shaped-cart-menu-trigger__icon' );

		if ( ! empty( $s['menuShowCount'] ) ) {
			$html .= '<span class="shaped-cart-menu-trigger__count" data-shaped-cart-count>' . esc_html( (string) $count ) . '</span>';
		}
		$html .= '</span>';

		if ( ! empty( $s['menuShowTotal'] ) ) {
			$html .= wp_kses( '<span class="shaped-cart-menu-trigger__total" data-shaped-cart-total>' . WC()->cart->get_cart_subtotal() . '</span>', self::html_allowlist() );
		}

		$html .= '</a>';

		return $html;
	}
}
