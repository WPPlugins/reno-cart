<?php
/**
 * Single source of truth for reading and writing ShapedCart's settings.
 *
 * Every other class reads settings through `get()` and the REST controller is
 * the only caller of `save()` — nothing else in the plugin touches
 * `get_option()`/`update_option()` for this option directly.
 *
 * @package ShapedCart
 */

namespace ShapedPlugin\ShapedCart\Settings;

defined( 'ABSPATH' ) || exit;

/**
 * Reads, validates, and persists the `shaped_cart_settings` option.
 */
class Settings_Repository {

	/**
	 * The tags an `inline_html` value may use: strong, b, em and i, matched
	 * with any attributes (which are dropped). Everything else in the value
	 * is text. drawer.js (INLINE_TAG_RE) and the admin preview split labels
	 * with the same pattern.
	 */
	const INLINE_TAG_PATTERN = '@(</?(?:strong|b|em|i)\\b[^>]*>)@i';

	/**
	 * Return the effective settings: saved values merged over defaults, with
	 * any unknown/stale keys dropped.
	 *
	 * @return array<string, mixed>
	 */
	public function get() {
		$defaults = Settings_Schema::defaults();
		$saved    = get_option( SHAPED_CART_OPTION, array() );

		if ( ! is_array( $saved ) ) {
			$saved = array();
		}

		// Only keys the current schema knows about survive — old/removed keys
		// left over from a previous version are dropped, not carried forward.
		$saved = array_intersect_key( $saved, $defaults );

		return array_merge( $defaults, $saved );
	}

	/**
	 * Validate and sanitize a raw input array against the schema.
	 *
	 * Unknown keys are silently dropped. Values that fail validation for a
	 * known key (e.g. an enum value outside its allowed list) are reported as
	 * errors instead of being coerced or silently ignored, so the caller can
	 * reject the whole request rather than save a partially-broken state.
	 *
	 * @param array $input Raw input, e.g. from a REST request body.
	 * @return array{values: array<string, mixed>, errors: array<string, string>}
	 */
	public function sanitize( array $input ) {
		$fields = Settings_Schema::fields();
		$values = array();
		$errors = array();

		foreach ( $input as $key => $raw ) {
			if ( ! isset( $fields[ $key ] ) ) {
				continue; // Unknown key — dropped, not saved.
			}

			$field  = $fields[ $key ];
			$result = $this->sanitize_field( $key, $raw, $field );

			if ( is_wp_error( $result ) ) {
				$errors[ $key ] = $result->get_error_message();
				continue;
			}

			$values[ $key ] = $result;
		}

		// Keep the field-border colour in step with the border colour, the
		// same relationship the design keeps: one control drives both.
		if ( isset( $values['cartBorder'] ) && ! isset( $input['cartFieldBorder'] ) ) {
			$values['cartFieldBorder'] = $values['cartBorder'];
		}

		return array(
			'values' => $values,
			'errors' => $errors,
		);
	}

	/**
	 * Sanitize a single field value against its schema definition.
	 *
	 * @param string $key   Field key (used only for error messages).
	 * @param mixed  $raw   Raw value.
	 * @param array  $field Field definition (type, default, enum/min/max).
	 * @return mixed|\WP_Error Sanitized value, or a WP_Error on validation failure.
	 */
	private function sanitize_field( $key, $raw, array $field ) {
		switch ( $field['type'] ) {
			case 'bool':
				return rest_sanitize_boolean( $raw );

			case 'int':
				$value = absint( $raw );
				if ( isset( $field['min'] ) && $value < $field['min'] ) {
					$value = $field['min'];
				}
				if ( isset( $field['max'] ) && $value > $field['max'] ) {
					$value = $field['max'];
				}
				return $value;

			case 'string':
				return sanitize_text_field( (string) $raw );

			case 'inline_html':
				return self::sanitize_inline_html( (string) $raw );

			case 'url':
				$value = trim( (string) $raw );
				return '' === $value ? '' : esc_url_raw( $value );

			case 'color':
				$raw = trim( (string) $raw );
				// Allow an optional 7th/8th-digit alpha channel (#RRGGBBAA) —
				// modern CSS supports it directly, but sanitize_hex_color()
				// only recognizes the plain 3/6-digit form.
				if ( preg_match( '/^#[0-9a-f]{8}$/i', $raw ) ) {
					return strtolower( $raw );
				}
				$value = sanitize_hex_color( $raw );
				return null === $value
					? new \WP_Error(
						'shaped_cart_invalid_color',
						sprintf(
						/* translators: %s: field key */
							__( '"%s" must be a valid hex color.', 'reno-cart' ),
							$key
						)
					)
					: $value;

			case 'dimension':
				$match = array();
				$raw   = trim( (string) $raw );
				// Unit is optional on input — a bare number (e.g. from a
				// pre-dimension-type stored value, or a merchant just typing
				// digits) falls back to the field's first allowed unit,
				// rather than failing the whole save over one field.
				if ( ! preg_match( '/^(-?\d+(?:\.\d+)?)(px|%|em|rem)?$/', $raw, $match ) ) {
					return new \WP_Error(
						'shaped_cart_invalid_dimension',
						sprintf(
						/* translators: %s: field key */
							__( '"%s" must be a number, optionally followed by a unit (px, %%, em, or rem).', 'reno-cart' ),
							$key
						)
					);
				}

				$number = (float) $match[1];
				$unit   = isset( $match[2] ) && '' !== $match[2] ? $match[2] : $field['units'][0];

				if ( ! in_array( $unit, $field['units'], true ) ) {
					return new \WP_Error(
						'shaped_cart_invalid_dimension_unit',
						sprintf(
						/* translators: 1: unit, 2: field key */
							__( '"%1$s" is not an allowed unit for "%2$s".', 'reno-cart' ),
							$unit,
							$key
						)
					);
				}

				// The declared min/max are written in px terms (e.g. a 44px tap
				// target). They only mean something for that unit — clamping
				// "3em" against a "24-96" px range would inflate it to 24em
				// (≈384px), the opposite of what the merchant typed. Other
				// units just get a generous sanity bound instead.
				if ( 'px' === $unit ) {
					if ( isset( $field['min'] ) && $number < $field['min'] ) {
						$number = $field['min'];
					}
					if ( isset( $field['max'] ) && $number > $field['max'] ) {
						$number = $field['max'];
					}
				} else {
					$number = max( -9999, min( 9999, $number ) );
				}

				// Keep whole numbers looking whole ("440px", not "440.0px").
				$formatted = ( floor( $number ) === $number ) ? (string) (int) $number : (string) $number;

				return $formatted . $unit;

			case 'menu_ref':
				$value = sanitize_text_field( (string) $raw );
				if ( '' === $value ) {
					return '';
				}
				$term_id = absint( $value );
				if ( $term_id <= 0 || ! term_exists( $term_id, 'nav_menu' ) ) {
					return new \WP_Error(
						'shaped_cart_invalid_menu',
						sprintf(
						/* translators: %s: field key */
							__( '"%s" must be an existing menu.', 'reno-cart' ),
							$key
						)
					);
				}
				return (string) $term_id;

			case 'enum':
				if ( ! in_array( $raw, $field['enum'], true ) ) {
					return new \WP_Error(
						'shaped_cart_invalid_enum',
						sprintf(
						/* translators: %s: field key */
							__( '"%s" is not one of the allowed values.', 'reno-cart' ),
							$key
						)
					);
				}
				return $raw;

			case 'enum_list':
				if ( ! is_array( $raw ) ) {
					return new \WP_Error(
						'shaped_cart_invalid_list',
						sprintf(
						/* translators: %s: field key */
							__( '"%s" must be a list.', 'reno-cart' ),
							$key
						)
					);
				}
				$clean = array();
				foreach ( $raw as $item ) {
					$item = sanitize_key( (string) $item );
					if ( ! in_array( $item, $field['enum'], true ) ) {
						return new \WP_Error(
							'shaped_cart_invalid_list_item',
							sprintf(
							/* translators: 1: list item, 2: field key */
								__( '"%1$s" is not an allowed value for "%2$s".', 'reno-cart' ),
								$item,
								$key
							)
						);
					}
					$clean[] = $item;
				}
				return array_values( array_unique( $clean ) );

			default:
				return sanitize_text_field( (string) $raw );
		}
	}

	/**
	 * Sanitize an `inline_html` value: text with optional emphasis tags.
	 *
	 * Stored as the merchant typed it, not entity-encoded: "Free & fast >
	 * $50" stays exactly that, so the admin field shows it back unchanged
	 * (wp_kses() would store "&amp;" and "&gt;", and cut everything after a
	 * bare "<"). The emphasis tags are kept without attributes; any other
	 * real tag is removed, script/style blocks with their contents; a "<"
	 * that starts no tag ("Orders < $50", "I <3 you") is text. The text is
	 * escaped when rendered — see inline_html_markup().
	 *
	 * @param string $value Raw value.
	 * @return string
	 */
	public static function sanitize_inline_html( $value ) {
		$value = (string) preg_replace( '@<(script|style)[^>]*?>.*?</\\1>@si', '', $value );
		$parts = preg_split( self::INLINE_TAG_PATTERN, $value, -1, PREG_SPLIT_DELIM_CAPTURE );
		$clean = '';

		foreach ( $parts as $i => $part ) {
			$clean .= $i % 2
				? self::bare_inline_tag( $part )
				: preg_replace( '@<!--.*?-->|</?[a-z][^>]*>@is', '', $part );
		}

		// One line, like sanitize_text_field(): labels render inline.
		return trim( (string) preg_replace( '/\s+/', ' ', $clean ) );
	}

	/**
	 * Markup for an `inline_html` value: the emphasis tags as tags, all other
	 * text escaped. esc_html() leaves an entity the merchant typed ("&amp;")
	 * alone rather than escaping it twice; drawer.js does the same.
	 *
	 * @param string $value Sanitized value (see sanitize_inline_html()).
	 * @return string
	 */
	public static function inline_html_markup( $value ) {
		$parts  = preg_split( self::INLINE_TAG_PATTERN, (string) $value, -1, PREG_SPLIT_DELIM_CAPTURE );
		$markup = '';

		foreach ( $parts as $i => $part ) {
			$markup .= $i % 2 ? self::bare_inline_tag( $part ) : esc_html( $part );
		}

		return $markup;
	}

	/**
	 * An emphasis tag matched by INLINE_TAG_PATTERN, lowercased and without
	 * its attributes: '<STRONG class="x">' becomes '<strong>'.
	 *
	 * @param string $tag Matched tag.
	 * @return string
	 */
	private static function bare_inline_tag( $tag ) {
		preg_match( '@^<(/?)([a-z]+)@i', $tag, $match );

		return '<' . $match[1] . strtolower( $match[2] ) . '>';
	}

	/**
	 * Merge sanitized values over the current settings and persist.
	 *
	 * @param array $values Already-sanitized values (see sanitize()).
	 * @return array<string, mixed> The full, effective settings after saving.
	 */
	public function save( array $values ) {
		$current = $this->get();
		$merged  = array_merge( $current, $values );

		update_option( SHAPED_CART_OPTION, $merged, false );

		return $this->get();
	}

	/**
	 * Reset settings back to schema defaults.
	 *
	 * @return array<string, mixed>
	 */
	public function reset() {
		delete_option( SHAPED_CART_OPTION );

		return $this->get();
	}

	/**
	 * Delete the settings option entirely (used by uninstall.php).
	 */
	public static function delete() {
		delete_option( SHAPED_CART_OPTION );
	}
}
