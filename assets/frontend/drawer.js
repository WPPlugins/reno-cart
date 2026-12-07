/**
 * ShapedCart storefront runtime — vanilla JS, no framework, no bundler.
 *
 * Talks to the WooCommerce Store API directly for every cart-changing
 * action, re-renders the drawer from the response, and manages the drawer's
 * dialog accessibility (focus trap, Esc, focus return).
 */
( function () {
	'use strict';

	var cfg = window.shapedCartFrontend || {};
	var root = document.getElementById( 'shaped-cart' );
	if ( ! root ) {
		return;
	}

	var itemsWrap = root.querySelector( '.shaped-cart__body--items' );
	// Only the list is rebuilt on a cart change. The extension area beside it
	// belongs to whichever plugin filled it. A page cached before 0.3.0 has no
	// list wrapper, and this file is served to it under the old version query
	// string: rebuild the whole body there, as 0.2.x did.
	var itemsList = root.querySelector( '.shaped-cart__items-list' ) || itemsWrap;
	var emptyWrap = root.querySelector( '.shaped-cart__body--empty' );
	var footerWrap = root.querySelector( '.shaped-cart__footer' );
	var liveRegion = root.querySelector( '.shaped-cart__live' );
	var lastFocused = null;
	var currentNonce = cfg.nonce || '';
	// Bumped on every Store API call, so a slow background resync can tell
	// that a newer request (a cart action or refresh) started after it.
	var requestSeq = 0;

	/* ---------------------------------------------------------------- */
	/* Store API helper                                                  */
	/* ---------------------------------------------------------------- */

	/**
	 * Call a Store API cart route.
	 *
	 * @param {string} path   Path relative to storeApiRoot, e.g. 'cart/add-item'.
	 * @param {Object} [body] JSON body for POST requests.
	 * @return {Promise<Object>} Parsed JSON response.
	 */
	function storeApi( path, body ) {
		requestSeq++;
		var url = ( cfg.storeApiRoot || '/wp-json/wc/store/v1/' ) + path;
		var opts = {
			method: body ? 'POST' : 'GET',
			credentials: 'same-origin',
			cache: 'no-store',
			headers: {
				'Content-Type': 'application/json',
				Nonce: currentNonce,
				// Lets Item_Data_Context apply the cart-page context while the
				// Store API collects item_data, for add-ons that gate on is_cart(),
				// and asks for the free shipping progress, which the server works
				// out only for these requests (Drawer_Renderer::store_api_cart_data()).
				'X-Shaped-Cart': '1',
			},
		};
		if ( body ) {
			opts.body = JSON.stringify( body );
		}

		return fetch( url, opts ).then( function ( response ) {
			var freshNonce = response.headers.get( 'Nonce' );
			if ( freshNonce ) {
				currentNonce = freshNonce;
			}
			return response.json().then( function ( data ) {
				if ( ! response.ok ) {
					throw new Error( ( data && data.message ) || cfg.i18n.error );
				}
				return data;
			} );
		} );
	}

	/* ---------------------------------------------------------------- */
	/* Money formatting (Store API returns minor-unit integers)          */
	/* ---------------------------------------------------------------- */

	/**
	 * Format a Store API minor-unit amount into a plain digit string (no
	 * currency symbol) using the response's own currency metadata.
	 *
	 * @param {string|number} amount  Minor-unit amount, e.g. "1999".
	 * @param {Object}        totals  A Store API totals object carrying
	 *                                currency_minor_unit/symbol/separators.
	 * @return {string}
	 */
	function formatNumber( amount, totals ) {
		// `|| 2` would turn a zero-decimal currency (JPY, KRW: minor unit 0)
		// into a two-decimal one and show ¥1,200 as ¥12.00. Fall back to 2
		// only when the field is missing.
		var minorUnit = parseInt( totals.currency_minor_unit, 10 );
		if ( isNaN( minorUnit ) ) {
			minorUnit = 2;
		}
		var value = ( parseInt( amount, 10 ) || 0 ) / Math.pow( 10, minorUnit );
		var formatted = value.toFixed( minorUnit ).replace(
			'.',
			totals.currency_decimal_separator || '.'
		);

		if ( totals.currency_thousand_separator ) {
			var parts = formatted.split( totals.currency_decimal_separator || '.' );
			parts[ 0 ] = parts[ 0 ].replace(
				/\B(?=(\d{3})+(?!\d))/g,
				totals.currency_thousand_separator
			);
			formatted = parts.join( totals.currency_decimal_separator || '.' );
		}

		return formatted;
	}

	/**
	 * Format a Store API minor-unit amount as a plain-text price string
	 * (symbol + number, no markup) — used only where PHP's own output for
	 * the same value is plain text too (e.g. the savings amount, which
	 * WooCommerce itself renders via `wp_strip_all_tags( wc_price( ... ) )`).
	 * Everywhere PHP outputs rich `wc_price()` markup, use wcPriceHtml()
	 * instead so a price's markup doesn't change on a client-side re-render.
	 *
	 * @param {string|number} amount Minor-unit amount, e.g. "1999".
	 * @param {Object}        totals Store API totals/prices object.
	 * @return {string}
	 */
	function money( amount, totals ) {
		return ( totals.currency_prefix || '' ) + formatNumber( amount, totals ) + ( totals.currency_suffix || '' );
	}

	/**
	 * Build the same markup WooCommerce's own wc_price() produces
	 * (<span class="woocommerce-Price-amount amount"><bdi>...</bdi></span>,
	 * with the currency symbol in its own <span class="woocommerce-
	 * Price-currencySymbol">), so a price's markup doesn't change between
	 * the server-rendered page load and a client-side re-render (quantity
	 * change, coupon apply/remove).
	 *
	 * @param {string|number} amount Minor-unit amount, e.g. "1999".
	 * @param {Object}        totals Store API totals/prices object.
	 * @return {string}
	 */
	function wcPriceHtml( amount, totals ) {
		var number = escapeHtml( formatNumber( amount, totals ) );
		var prefix = totals.currency_prefix || '';
		var suffix = totals.currency_suffix || '';
		var symbol = prefix || suffix;
		var symbolSpan = '<span class="woocommerce-Price-currencySymbol" translate="no">' + escapeHtml( symbol ) + '</span>';
		var inner = prefix ? symbolSpan + number : number + symbolSpan;

		return '<span class="woocommerce-Price-amount amount"><bdi>' + inner + '</bdi></span>';
	}

	/* ---------------------------------------------------------------- */
	/* Rendering                                                         */
	/* ---------------------------------------------------------------- */

	/**
	 * Escape text for safe insertion into innerHTML, in text content and in
	 * quoted attribute values alike. Quotes must be escaped too: serialising
	 * a text node (the textContent/innerHTML trick) leaves `"` and `'` as is,
	 * which let a value close the attribute it was written into.
	 *
	 * @param {string} text Raw text.
	 * @return {string}
	 */
	function escapeHtml( text ) {
		return String( text == null ? '' : text )
			.replace( /&/g, '&amp;' )
			.replace( /</g, '&lt;' )
			.replace( />/g, '&gt;' )
			.replace( /"/g, '&quot;' )
			.replace( /'/g, '&#39;' );
	}

	/**
	 * Decode HTML entities in a Store API error message (WooCommerce
	 * pre-escapes these for HTML insertion, e.g. `&quot;ads&quot;`) back to
	 * plain text for safe `.textContent` display. Parsed inside an inert
	 * <template>, so nothing in it executes or loads while parsing: a
	 * detached <div> would still fire an `<img onerror>`.
	 *
	 * @param {string} text Entity-encoded text.
	 * @return {string}
	 */
	function decodeEntities( text ) {
		var tpl = document.createElement( 'template' );
		tpl.innerHTML = String( text == null ? '' : text );
		return tpl.content.textContent || '';
	}

	var ITEM_DATA_TAGS = [ 'A', 'B', 'EM', 'I', 'STRONG', 'BR', 'ABBR', 'SPAN' ];
	var ITEM_DATA_ATTRS = [ 'target', 'href', 'rel', 'name', 'download', 'class', 'title' ];
	var ITEM_DATA_PROTOCOLS = [ 'http:', 'https:', 'mailto:', 'tel:' ];

	/**
	 * Whether a link href is safe to keep. Resolved through the browser's own
	 * URL parser rather than a regex, so scheme obfuscation the parser itself
	 * strips (tabs/newlines/control characters, e.g. `java&#9;script:`) can't
	 * slip a `javascript:`/`data:` link past the check. Relative URLs resolve
	 * against the current page and so inherit its http(s) protocol.
	 *
	 * @param {string} href Attribute value.
	 * @return {boolean}
	 */
	function isSafeHref( href ) {
		try {
			return -1 !== ITEM_DATA_PROTOCOLS.indexOf( new URL( href, window.location.href ).protocol );
		} catch ( e ) {
			return false;
		}
	}

	/**
	 * Sanitize a cart item data string down to the same tags/attributes the
	 * WooCommerce Cart block allows (and Drawer_Renderer::item_data_allowlist()
	 * mirrors): disallowed elements are unwrapped to their text, disallowed
	 * attributes and non-http(s)/mailto/tel links are dropped.
	 * Parsed inside an inert <template>, so nothing executes or loads while
	 * parsing — never parse raw item data into a regular element, where an
	 * `<img onerror>` fires even while detached.
	 *
	 * @param {string} html Raw HTML from the Store API.
	 * @return {string}
	 */
	function sanitizeItemDataHtml( html ) {
		var tpl = document.createElement( 'template' );
		tpl.innerHTML = String( html == null ? '' : html );

		( function clean( parent ) {
			Array.prototype.slice.call( parent.childNodes ).forEach( function ( node ) {
				if ( 3 === node.nodeType ) {
					return;
				}
				if ( 1 !== node.nodeType ) {
					node.remove();
					return;
				}
				clean( node );
				if ( -1 === ITEM_DATA_TAGS.indexOf( node.tagName ) ) {
					if ( 'SCRIPT' === node.tagName || 'STYLE' === node.tagName ) {
						node.remove();
					} else {
						node.replaceWith.apply( node, Array.prototype.slice.call( node.childNodes ) );
					}
					return;
				}
				Array.prototype.slice.call( node.attributes ).forEach( function ( attr ) {
					var name = attr.name.toLowerCase();
					if ( -1 === ITEM_DATA_ATTRS.indexOf( name ) ) {
						node.removeAttribute( attr.name );
					} else if ( 'href' === name && ! isSafeHref( attr.value ) ) {
						node.removeAttribute( attr.name );
					}
				} );
			} );
		} )( tpl.content );

		return tpl.innerHTML;
	}

	/**
	 * Render a Store API cart item's `item_data` (personalisations, gift
	 * messages, product add-ons) as "Key: Value" rows — the JS twin of
	 * Drawer_Renderer::format_item_data().
	 *
	 * @param {Array} itemData Store API item_data entries.
	 * @return {string}
	 */
	function renderItemData( itemData ) {
		var rows = '';
		( itemData || [] ).forEach( function ( data ) {
			if ( ! data || data.hidden ) {
				return;
			}
			var key = data.key || data.name || '';
			var display = sanitizeItemDataHtml( data.display || data.value || '' );

			// Emptiness is judged on the sanitized markup's text, read back
			// through an inert <template> — see sanitizeItemDataHtml().
			var text = document.createElement( 'template' );
			text.innerHTML = display;
			if ( ! text.content.textContent.trim() ) {
				return;
			}

			rows +=
				'<div class="shaped-cart__item-data-row">' +
				( key ? '<span class="shaped-cart__item-data-key">' + sanitizeItemDataHtml( key ) + ':</span> ' : '' ) +
				'<span class="shaped-cart__item-data-value">' + display + '</span>' +
				'</div>';
		} );
		return rows ? '<div class="shaped-cart__item-data">' + rows + '</div>' : '';
	}

	/**
	 * Tell other scripts what the drawer just did. Dispatched on the drawer
	 * root and bubbling, so a listener on `document` hears every one.
	 *
	 * @param {string} name     Event name, without the `shaped-cart:` prefix.
	 * @param {Object} [detail] Event detail.
	 */
	function notify( name, detail ) {
		root.dispatchEvent( new CustomEvent( 'shaped-cart:' + name, { bubbles: true, detail: detail || {} } ) );
	}

	/**
	 * Re-render the drawer from a Store API cart response, then announce the
	 * new cart as `shaped-cart:updated` with the response as `detail.cart`.
	 *
	 * @param {Object}  cart     Store API `/cart` response.
	 * @param {boolean} [silent] Skip the live-region announcement.
	 */
	function renderCart( cart, silent ) {
		paintCart( cart, silent );
		notify( 'updated', { cart: cart } );
	}

	/**
	 * Rebuild the drawer's item list, subtotal, coupons, and every trigger's
	 * count badge from a Store API cart response.
	 *
	 * @param {Object}  cart     Store API `/cart` response.
	 * @param {boolean} [silent] Skip the live-region announcement.
	 */
	function paintCart( cart, silent ) {
		var count = cart.items_count || 0;

		document.querySelectorAll( '[data-shaped-cart-count]' ).forEach( function ( el ) {
			el.textContent = String( count );
		} );

		var subtotalEls = document.querySelectorAll(
			'[data-shaped-cart-subtotal], [data-shaped-cart-total]'
		);
		subtotalEls.forEach( function ( el ) {
			el.innerHTML = wcPriceHtml( cart.totals.total_items, cart.totals );
		} );

		document.querySelectorAll( '[data-shaped-cart-grand-total], [data-shaped-cart-checkout-total]' ).forEach( function ( el ) {
			el.innerHTML = wcPriceHtml( cart.totals.total_price, cart.totals );
		} );

		// The Total row's crossed-out "regular" total, shown only while a
		// discount is applied — mirrors a single item's regular/current
		// price pair. The element doesn't exist in the DOM at all unless a
		// discount was already applied at server-render time, so it has to
		// be created/removed here, not just updated in place (same pattern
		// as the discount rows below).
		var totalPriceWrap = root.querySelector( '.shaped-cart__row--total .shaped-cart__row-price' );
		if ( totalPriceWrap ) {
			var totalDiscount = ( parseInt( cart.totals.total_discount, 10 ) || 0 ) + ( parseInt( cart.totals.total_discount_tax, 10 ) || 0 );
			var totalRegularEl = totalPriceWrap.querySelector( '[data-shaped-cart-total-regular]' );
			if ( 'regularSale' === cfg.totalStyle && totalDiscount > 0 ) {
				if ( ! totalRegularEl ) {
					totalRegularEl = document.createElement( 'span' );
					totalRegularEl.className = 'shaped-cart__item-price-regular';
					totalRegularEl.setAttribute( 'data-shaped-cart-total-regular', '' );
					totalPriceWrap.insertBefore( totalRegularEl, totalPriceWrap.firstChild );
				}
				totalRegularEl.innerHTML = wcPriceHtml( ( parseInt( cart.totals.total_price, 10 ) || 0 ) + totalDiscount, cart.totals );
			} else if ( totalRegularEl ) {
				totalRegularEl.remove();
			}
		}

		document.querySelectorAll( '.shaped-cart-bubble' ).forEach( function ( bubble ) {
			if ( bubble.dataset.hideEmpty === '1' ) {
				bubble.style.display = count === 0 ? 'none' : '';
			}
		} );

		paintFreeShipping( cart );

		if ( ! itemsWrap || ! itemsList ) {
			return;
		}

		if ( 0 === cart.items.length ) {
			itemsList.innerHTML = '';
			itemsWrap.hidden = true;
			if ( emptyWrap ) {
				emptyWrap.hidden = false;
			}
			if ( footerWrap ) {
				footerWrap.hidden = true;
			}
			return;
		}

		itemsWrap.hidden = false;
		if ( emptyWrap ) {
			emptyWrap.hidden = true;
		}
		if ( footerWrap ) {
			footerWrap.hidden = false;
		}

		var html = '<ul class="shaped-cart__items">';
		cart.items.forEach( function ( item ) {
			html += renderItem( item );
		} );
		html += '</ul>';
		itemsList.innerHTML = html;

		var couponsWrap = root.querySelector( '.shaped-cart__footer' );
		if ( couponsWrap ) {
			couponsWrap
				.querySelectorAll( '.shaped-cart__row--discount' )
				.forEach( function ( el ) {
					el.remove();
				} );
			( cart.coupons || [] ).forEach( function ( coupon ) {
				var row = document.createElement( 'div' );
				row.className = 'shaped-cart__row shaped-cart__row--discount';
				row.innerHTML =
					'<div class="shaped-cart__coupon-chip-wrap">' +
					'<span class="shaped-cart__coupon-static-label">' + escapeHtml( cfg.i18n.coupon ) + '</span>' +
					'<span class="shaped-cart__coupon-chip">' +
					'<span>' + escapeHtml( decodeEntities( coupon.code ) ) + '</span>' +
					'<button type="button" class="shaped-cart__coupon-remove" data-shaped-cart-remove-coupon="' +
					escapeHtml( decodeEntities( coupon.code ) ) +
					'" aria-label="' + escapeHtml( cfg.i18n.removeCoupon ) + '">&times;</button>' +
					'</span>' +
					'</div>' +
					'<span class="shaped-cart__discount-amount">&minus; ' + wcPriceHtml( coupon.totals.total_discount, cart.totals ) + '</span>';
				var subtotalRow = couponsWrap.querySelector( '.shaped-cart__row--subtotal' );
				if ( subtotalRow ) {
					subtotalRow.insertAdjacentElement( 'afterend', row );
				} else {
					couponsWrap.insertBefore( row, couponsWrap.firstChild );
				}
			} );

			// The Shipping row, like the discount rows above, can't just be
			// updated in place — whether it applies at all depends on cart
			// CONTENTS (e.g. an empty cart never needs shipping), which is
			// exactly what changes on every add/remove. If it was empty at
			// server-render time the row was never rendered in the first
			// place, so it has to be created/removed here too, positioned
			// after the last discount row (or Subtotal, if none).
			var shippingRow = couponsWrap.querySelector( '.shaped-cart__row--shipping' );
			var hasShippingRate = ( cart.shipping_rates || [] ).some( function ( pkg ) {
				return pkg.shipping_rates && pkg.shipping_rates.length;
			} );
			if ( cfg.showShipping && cart.needs_shipping && hasShippingRate ) {
				if ( ! shippingRow ) {
					shippingRow = document.createElement( 'div' );
					shippingRow.className = 'shaped-cart__row shaped-cart__row--shipping';
					shippingRow.innerHTML = '<span>' + escapeHtml( cfg.shippingLabel ) + '</span><span data-shaped-cart-shipping></span>';
					var lastDiscountRow = couponsWrap.querySelectorAll( '.shaped-cart__row--discount' );
					var shippingAnchor = lastDiscountRow.length
						? lastDiscountRow[ lastDiscountRow.length - 1 ]
						: couponsWrap.querySelector( '.shaped-cart__row--subtotal' );
					if ( shippingAnchor ) {
						shippingAnchor.insertAdjacentElement( 'afterend', shippingRow );
					} else {
						couponsWrap.insertBefore( shippingRow, couponsWrap.firstChild );
					}
				}
				var shippingTotal = ( parseInt( cart.totals.total_shipping, 10 ) || 0 ) + ( parseInt( cart.totals.total_shipping_tax, 10 ) || 0 );
				shippingRow.querySelector( '[data-shaped-cart-shipping]' ).innerHTML =
					shippingTotal > 0 ? wcPriceHtml( shippingTotal, cart.totals ) : escapeHtml( cfg.i18n.shippingFree );
			} else if ( shippingRow ) {
				shippingRow.remove();
			}
		}

		if ( ! silent ) {
			announce( count );
		}
	}

	// Settings_Repository::INLINE_TAG_PATTERN: the emphasis tags a free
	// shipping label may use. Everything else in a label is text.
	var INLINE_TAG_RE = /(<\/?(?:strong|b|em|i)\b[^>]*>)/i;

	/**
	 * Markup for a free shipping label — the twin of
	 * Settings_Repository::inline_html_markup(): emphasis tags kept bare,
	 * all other text escaped. Like esc_html(), an entity the merchant typed
	 * ("&amp;") is not escaped a second time: each text part is decoded first,
	 * with "<" protected so the parse can't treat it as a tag, inside an
	 * inert <template>.
	 *
	 * @param {string} label Label setting (already sanitized on save).
	 * @return {string}
	 */
	function inlineHtml( label ) {
		return String( label == null ? '' : label )
			.split( INLINE_TAG_RE )
			.map( function ( part, i ) {
				if ( i % 2 ) {
					var tag = /^<(\/?)([a-z]+)/i.exec( part );
					return '<' + tag[ 1 ] + tag[ 2 ].toLowerCase() + '>';
				}
				var tpl = document.createElement( 'template' );
				tpl.innerHTML = part.replace( /</g, '&lt;' );
				return escapeHtml( tpl.content.textContent );
			} )
			.join( '' );
	}

	/**
	 * Update the free shipping bar from the progress the server adds to the
	 * Store API cart (`extensions['shaped-cart'].free_shipping`, see
	 * Drawer_Renderer::store_api_cart_data()). The goal, zone and qualifying
	 * total are all worked out there, the way WooCommerce's Free shipping
	 * method works them out, so nothing is recomputed here. Null hides the
	 * bar: an empty cart, no shipping needed, or no goal in the zone.
	 *
	 * @param {Object} cart Store API `/cart` response.
	 */
	function paintFreeShipping( cart ) {
		var bar = root.querySelector( '[data-shaped-cart-fsb]' );
		if ( ! bar ) {
			return;
		}

		var extension = ( cart.extensions && cart.extensions[ 'shaped-cart' ] ) || {};
		var progress = extension.free_shipping;
		if ( ! progress ) {
			bar.hidden = true;
			return;
		}

		var labels = cfg.freeShipping || {};
		var label = inlineHtml( progress.reached ? labels.reachedText : labels.text );
		var percent = progress.reached ? 100 : Math.max( 0, Math.min( 100, Number( progress.percent ) || 0 ) );

		bar.querySelector( '[data-shaped-cart-fsb-text]' ).innerHTML = label
			.split( '{remaining_amount}' )
			.join( wcPriceHtml( progress.remaining, cart.totals ) );
		bar.querySelector( '.shaped-cart__fsb-fill' ).style.width = percent + '%';
		bar.querySelector( '.shaped-cart__fsb-track' ).setAttribute( 'aria-valuenow', String( Math.round( percent ) ) );
		bar.classList.toggle( 'is-reached', !! progress.reached );
		bar.hidden = false;
	}

	/**
	 * Render one cart item's markup from its Store API item object.
	 *
	 * @param {Object} item Store API cart item.
	 * @return {string}
	 */
	function renderItem( item ) {
		var qty = item.quantity;
		var unitRegular = parseInt( item.prices.regular_price, 10 ) || 0;
		var unitSale = parseInt( item.prices.sale_price, 10 ) || 0;
		var unitCurrent = parseInt( item.prices.price, 10 ) || 0;
		var onSale = unitRegular > 0 && unitSale < unitRegular;

		// Line totals (unit price x quantity) — matches Cart_Markup::item_price()'s
		// use of WC_Cart::get_product_subtotal()/wc_get_price_to_display() with
		// a 'qty' arg, not a per-unit price. Deliberately not cart.totals.line_total/
		// line_subtotal — those are coupon-discount-aware Store API concepts,
		// whereas this (like the classic PHP render) is the pre-coupon catalog
		// price, with any coupon discount shown separately in the footer.
		var lineCurrent = unitCurrent * qty;
		var lineRegular = unitRegular * qty;

		var regularPrice = '';
		if ( cfg.showRegular && onSale ) {
			regularPrice = '<span class="shaped-cart__item-price-regular">' + wcPriceHtml( lineRegular, item.prices ) + '</span>';
		}

		var savings = '';
		if ( cfg.prodSavings && onSale ) {
			var percentage = Math.round( ( ( unitRegular - unitSale ) / unitRegular ) * 100 ) + '%';
			var amount = money( ( unitRegular - unitSale ) * qty, item.prices );
			var text = String( cfg.savingsText || '' )
				.replace( '{saving_percentage}', percentage )
				.replace( '{saving_amount}', amount );
			savings = '<span class="shaped-cart__item-savings">' + escapeHtml( text ) + '</span>';
		}

		var image =
			item.images && item.images[ 0 ]
				? '<img src="' + escapeHtml( item.images[ 0 ].thumbnail ) + '" alt="" width="64" height="64">'
				: '';

		var variation = '';
		// `!== false` rather than truthy for both toggles below: a page served
		// from a full-page cache built before these keys existed carries an
		// older inline config, but the server still hands it the current
		// drawer.js — a missing key must fall back to the setting's default
		// (on), not silently switch the section off.
		if ( false !== cfg.showVariation && item.variation && item.variation.length ) {
			// Same output as Drawer_Renderer::format_variation_attributes(): empty
			// values skipped, "Attr: Value" pairs joined with " / ".
			var parts = [];
			item.variation.forEach( function ( v ) {
				if ( '' !== String( v.value ) ) {
					parts.push( escapeHtml( decodeEntities( v.attribute ) ) + ': ' + escapeHtml( decodeEntities( v.value ) ) );
				}
			} );
			if ( parts.length ) {
				variation = '<div class="shaped-cart__item-meta">' + parts.join( ' / ' ) + '</div>';
			}
		}

		var itemData = false !== cfg.showItemData ? renderItemData( item.item_data ) : '';

		// Server-computed with the plugin's own threshold/text settings (see
		// Drawer_Renderer::store_api_item_data()), not Store API's
		// low_stock_remaining, which uses WooCommerce's threshold.
		var extension = ( item.extensions && item.extensions[ 'shaped-cart' ] ) || {};
		var stockBadge = extension.stock_badge
			? '<div class="shaped-cart__item-stock">' + escapeHtml( extension.stock_badge ) + '</div>'
			: '';

		// Same rule as Drawer_Renderer::render_item_controls(): no stepper when
		// the setting is off or the product is "Sold individually".
		var controls = '';
		if ( false !== cfg.showQty && ! item.sold_individually ) {
			controls =
				'<div class="shaped-cart__item-controls">' +
				'<div class="shaped-cart__qty" role="group" aria-label="' + escapeHtml( cfg.i18n.quantity ) + '">' +
				'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-decrease aria-label="' + escapeHtml( cfg.i18n.decreaseQuantity ) + '"' + ( item.quantity <= 1 ? ' disabled' : '' ) + '>&minus;</button>' +
				'<input type="number" inputmode="numeric" min="1" class="shaped-cart__qty-input" value="' + escapeHtml( item.quantity ) + '" aria-label="' + escapeHtml( cfg.i18n.quantity ) + '">' +
				'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-increase aria-label="' + escapeHtml( cfg.i18n.increaseQuantity ) + '">+</button>' +
				'</div>' +
				'</div>';
		}

		return (
			'<li class="shaped-cart__item" data-shaped-cart-key="' + escapeHtml( item.key ) + '" data-shaped-cart-qty="' + escapeHtml( item.quantity ) + '">' +
			'<div class="shaped-cart__item-media">' +
			image +
			'<button type="button" class="shaped-cart__item-remove" data-shaped-cart-remove aria-label="' + escapeHtml( cfg.i18n.removeItem ) + '">' +
			'<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg>' +
			'</button>' +
			'</div>' +
			'<div class="shaped-cart__item-body">' +
			'<a class="shaped-cart__item-title" href="' + escapeHtml( item.permalink ) + '">' +
			escapeHtml( decodeEntities( item.name ) ) +
			'</a>' +
			variation +
			itemData +
			stockBadge +
			controls +
			'</div>' +
			'<div class="shaped-cart__item-price">' +
			'<div class="shaped-cart__item-price-row">' +
			regularPrice +
			'<span class="shaped-cart__item-price-current">' +
			wcPriceHtml( lineCurrent, item.prices ) +
			'</span>' +
			'</div>' +
			savings +
			'</div>' +
			'</li>'
		);
	}

	/**
	 * Announce a cart-count change via the live region.
	 *
	 * @param {number} count Current item count.
	 */
	function announce( count ) {
		if ( liveRegion ) {
			liveRegion.textContent = cfg.i18n.itemsInCart.replace( '{count}', String( count ) );
		}
	}

	/**
	 * Refresh the whole drawer from the Store API.
	 *
	 * @return {Promise<Object>}
	 */
	function refresh() {
		return storeApi( 'cart' ).then( renderCart );
	}

	/* ---------------------------------------------------------------- */
	/* Full-page cache / back-forward cache resync                       */
	/* ---------------------------------------------------------------- */

	/**
	 * Read a cookie that isn't HttpOnly.
	 *
	 * @param {string} name Cookie name.
	 * @return {string|null} Decoded value, or null when the cookie is unset.
	 */
	function readCookie( name ) {
		var match = document.cookie.match( new RegExp( '(?:^|;\\s*)' + name + '=([^;]*)' ) );
		return match ? decodeURIComponent( match[ 1 ] ) : null;
	}

	/**
	 * Whether WooCommerce says this browser's cart has items (it sets this
	 * cookie while the cart is non-empty).
	 *
	 * @return {boolean}
	 */
	function browserHasCartCookie() {
		return null !== readCookie( 'woocommerce_items_in_cart' );
	}

	/**
	 * Whether this page's markup shows a non-empty cart anywhere: drawer
	 * items, or a non-zero count on the drawer header, bubble or menu cart.
	 *
	 * @return {boolean}
	 */
	function pageShowsItems() {
		return !! root.querySelector( '.shaped-cart__item' ) || Array.prototype.some.call(
			document.querySelectorAll( '[data-shaped-cart-count]' ),
			function ( el ) {
				return ( parseInt( el.textContent, 10 ) || 0 ) > 0;
			}
		);
	}

	/**
	 * Whether the page was rendered from this browser's current cart: the
	 * hash printed into the drawer matches WooCommerce's cart-hash cookie.
	 * True for every normal, uncached page load, which then needs no request.
	 *
	 * @return {boolean}
	 */
	function pageMatchesCartCookie() {
		var renderedHash = root.getAttribute( 'data-shaped-cart-hash' );
		return !! renderedHash && renderedHash === readCookie( 'woocommerce_cart_hash' );
	}

	/**
	 * Item keys, quantities and coupon codes as currently shown in the
	 * drawer, in the same format as cartSignature().
	 *
	 * @return {string}
	 */
	function renderedCartSignature() {
		var items = Array.prototype.map.call( root.querySelectorAll( '.shaped-cart__item' ), function ( item ) {
			// The stepper is absent when the quantity selector is hidden, so
			// fall back to the quantity on the item itself.
			var qtyInput = item.querySelector( '.shaped-cart__qty-input' );
			return item.getAttribute( 'data-shaped-cart-key' ) + ':' + ( qtyInput ? qtyInput.value : item.getAttribute( 'data-shaped-cart-qty' ) );
		} );
		var coupons = Array.prototype.map.call( root.querySelectorAll( '[data-shaped-cart-remove-coupon]' ), function ( button ) {
			return button.getAttribute( 'data-shaped-cart-remove-coupon' );
		} );
		return items.join( '|' ) + '#' + coupons.join( '|' );
	}

	/**
	 * Item keys, quantities and coupon codes of a Store API cart, in the same
	 * format as renderedCartSignature().
	 *
	 * @param {Object} cart Store API `/cart` response.
	 * @return {string}
	 */
	function cartSignature( cart ) {
		var items = cart.items.map( function ( item ) {
			return item.key + ':' + item.quantity;
		} );
		var coupons = ( cart.coupons || [] ).map( function ( coupon ) {
			return decodeEntities( coupon.code );
		} );
		return items.join( '|' ) + '#' + coupons.join( '|' );
	}

	/**
	 * The drawer is server-rendered, so a page served from Varnish,
	 * Cloudflare, or the browser's back-forward cache can show a stale cart,
	 * or another visitor's. Re-read the real cart and re-render only when it
	 * differs, so an already-correct drawer isn't rebuilt under the visitor.
	 *
	 * @param {boolean} [force] Skip the cart-hash check. Used on back/forward
	 *                          cache restores: Store API cart changes don't
	 *                          update WooCommerce's cart-hash cookie, so it
	 *                          can still match a page that has gone stale.
	 */
	function syncWithServerCart( force ) {
		// Empty cart and nothing shown: no request, and no session created.
		if ( ! browserHasCartCookie() && ! pageShowsItems() ) {
			return;
		}
		if ( ! force && pageMatchesCartCookie() ) {
			return;
		}

		var request = storeApi( 'cart' );
		var seq = requestSeq;

		request
			.then( function ( cart ) {
				// A cart action or refresh started meanwhile renders a newer
				// cart than this snapshot; don't overwrite it.
				if ( seq !== requestSeq ) {
					return;
				}
				if ( cartSignature( cart ) !== renderedCartSignature() ) {
					renderCart( cart, true );
				} else {
					// Same items, but the free shipping bar also depends on the
					// shopper's zone, which can change without touching the
					// cart: an address entered at checkout, then Back. Repaint
					// just the bar; the items stay as they are.
					paintFreeShipping( cart );
				}
			} )
			.catch( function () {} );
	}

	/* ---------------------------------------------------------------- */
	/* Open / close + focus management                                   */
	/* ---------------------------------------------------------------- */

	/**
	 * Open the drawer as a modal dialog.
	 */
	function open() {
		// Already open: an add from inside the drawer refreshes it and asks to
		// open again, which must not move focus or forget what opened it.
		if ( root.classList.contains( 'is-open' ) ) {
			return;
		}

		lastFocused = document.activeElement;
		root.classList.add( 'is-open' );
		root.setAttribute( 'aria-hidden', 'false' );
		document.body.classList.add( 'shaped-cart-locked' );
		document.addEventListener( 'keydown', onKeydown );

		var closeBtn = root.querySelector( '.shaped-cart__close' );
		if ( closeBtn ) {
			closeBtn.focus();
		}

		notify( 'opened' );
	}

	/**
	 * Close the drawer and return focus to whatever opened it.
	 */
	function close() {
		if ( ! root.classList.contains( 'is-open' ) ) {
			return;
		}

		root.classList.remove( 'is-open' );
		root.setAttribute( 'aria-hidden', 'true' );
		document.body.classList.remove( 'shaped-cart-locked' );
		document.removeEventListener( 'keydown', onKeydown );

		if ( lastFocused && typeof lastFocused.focus === 'function' ) {
			lastFocused.focus();
		}

		notify( 'closed' );
	}

	/**
	 * Esc-to-close and Tab focus trapping while the drawer is open.
	 *
	 * @param {KeyboardEvent} event Keydown event.
	 */
	function onKeydown( event ) {
		if ( 'Escape' === event.key ) {
			close();
			return;
		}

		if ( 'Tab' !== event.key ) {
			return;
		}

		var focusable = root.querySelectorAll(
			'button, a[href], input, [tabindex]:not([tabindex="-1"])'
		);
		if ( ! focusable.length ) {
			return;
		}

		var first = focusable[ 0 ];
		var last = focusable[ focusable.length - 1 ];

		if ( event.shiftKey && document.activeElement === first ) {
			event.preventDefault();
			last.focus();
		} else if ( ! event.shiftKey && document.activeElement === last ) {
			event.preventDefault();
			first.focus();
		}
	}

	/* ---------------------------------------------------------------- */
	/* Cart-changing actions                                             */
	/* ---------------------------------------------------------------- */

	/**
	 * Update one item's quantity (0 removes it).
	 *
	 * @param {string} key      Cart item key.
	 * @param {number} quantity New quantity.
	 */
	function updateItem( key, quantity ) {
		storeApi( 'cart/update-item', { key: key, quantity: quantity } )
			.then( renderCart )
			.catch( refresh );
	}

	/**
	 * Remove one item entirely.
	 *
	 * @param {string} key Cart item key.
	 */
	function removeItem( key ) {
		storeApi( 'cart/remove-item', { key: key } ).then( renderCart ).catch( refresh );
	}

	/**
	 * Apply a coupon code, showing an inline error on failure.
	 *
	 * @param {string} code Coupon code.
	 */
	function applyCoupon( code ) {
		var errorEl = root.querySelector( '[data-shaped-cart-coupon-error]' );
		if ( errorEl ) {
			errorEl.hidden = true;
			errorEl.textContent = '';
		}

		storeApi( 'cart/apply-coupon', { code: code } )
			.then( renderCart )
			.catch( function ( err ) {
				if ( errorEl ) {
					errorEl.hidden = false;
					errorEl.textContent = decodeEntities( err.message );
				}
			} );
	}

	/**
	 * Remove an applied coupon.
	 *
	 * @param {string} code Coupon code.
	 */
	function removeCoupon( code ) {
		storeApi( 'cart/remove-coupon', { code: code } ).then( renderCart ).catch( refresh );
	}

	/**
	 * Flip the coupon field's expanded state.
	 *
	 * @param {Element} couponToggle The `[data-shaped-cart-coupon-toggle]` element.
	 */
	function toggleCoupon( couponToggle ) {
		var wrap = couponToggle.closest( '.shaped-cart__coupon' );
		var expanded = wrap.classList.toggle( 'is-expanded' );
		couponToggle.setAttribute( 'aria-expanded', expanded ? 'true' : 'false' );
	}

	/* ---------------------------------------------------------------- */
	/* Event wiring                                                      */
	/* ---------------------------------------------------------------- */

	document.addEventListener( 'click', function ( event ) {
		var openTrigger = event.target.closest( '[data-shaped-cart-open]' );
		if ( openTrigger ) {
			event.preventDefault();
			open();
			return;
		}

		if ( event.target.closest( '[data-shaped-cart-close]' ) ) {
			event.preventDefault();
			close();
			return;
		}

		var qtyBtn = event.target.closest( '[data-shaped-cart-qty-decrease], [data-shaped-cart-qty-increase]' );
		if ( qtyBtn ) {
			if ( qtyBtn.disabled ) {
				return;
			}
			var item = qtyBtn.closest( '.shaped-cart__item' );
			var input = item.querySelector( '.shaped-cart__qty-input' );
			var next = Math.max(
				1,
				parseInt( input.value, 10 ) + ( qtyBtn.hasAttribute( 'data-shaped-cart-qty-increase' ) ? 1 : -1 )
			);
			input.value = next;
			var decreaseBtn = item.querySelector( '[data-shaped-cart-qty-decrease]' );
			if ( decreaseBtn ) {
				decreaseBtn.disabled = next <= 1;
			}
			updateItem( item.getAttribute( 'data-shaped-cart-key' ), next );
			return;
		}

		if ( event.target.closest( '[data-shaped-cart-remove]' ) ) {
			var removeItemEl = event.target.closest( '.shaped-cart__item' );
			removeItem( removeItemEl.getAttribute( 'data-shaped-cart-key' ) );
			return;
		}

		var couponToggle = event.target.closest( '[data-shaped-cart-coupon-toggle]' );
		if ( couponToggle ) {
			toggleCoupon( couponToggle );
			return;
		}

		if ( event.target.closest( '[data-shaped-cart-apply-coupon]' ) ) {
			var couponWrap = event.target.closest( '.shaped-cart__coupon' );
			var codeInput = couponWrap.querySelector( '.shaped-cart__coupon-input' );
			if ( codeInput.value.trim() ) {
				applyCoupon( codeInput.value.trim() );
			}
			return;
		}

		var removeCouponBtn = event.target.closest( '[data-shaped-cart-remove-coupon]' );
		if ( removeCouponBtn ) {
			removeCoupon( removeCouponBtn.getAttribute( 'data-shaped-cart-remove-coupon' ) );
		}
	} );

	// The coupon toggle, the floating bubble, and the close button are all
	// role="button" elements, not real <button>s, so they need their own
	// Enter/Space activation — the browser only does that for free on
	// native form controls.
	document.addEventListener( 'keydown', function ( event ) {
		if ( 'Enter' !== event.key && ' ' !== event.key ) {
			return;
		}

		var couponToggle = event.target.closest( '[data-shaped-cart-coupon-toggle]' );
		if ( couponToggle ) {
			event.preventDefault();
			toggleCoupon( couponToggle );
			return;
		}

		var openTrigger = event.target.closest( '[data-shaped-cart-open][role="button"]' );
		if ( openTrigger ) {
			event.preventDefault();
			open();
			return;
		}

		var closeTrigger = event.target.closest( '[data-shaped-cart-close][role="button"]' );
		if ( closeTrigger ) {
			event.preventDefault();
			close();
		}
	} );

	document.addEventListener( 'change', function ( event ) {
		if ( ! event.target.classList.contains( 'shaped-cart__qty-input' ) ) {
			return;
		}
		var item = event.target.closest( '.shaped-cart__item' );
		var next = Math.max( 1, parseInt( event.target.value, 10 ) || 1 );
		event.target.value = next;
		var decreaseBtn = item.querySelector( '[data-shaped-cart-qty-decrease]' );
		if ( decreaseBtn ) {
			decreaseBtn.disabled = next <= 1;
		}
		updateItem( item.getAttribute( 'data-shaped-cart-key' ), next );
	} );

	// WooCommerce's classic AJAX add-to-cart fires this jQuery event on
	// document.body; jQuery is a hard dependency of WooCommerce's own
	// add-to-cart script, so it is present whenever that flow runs. Covers
	// archive/shop-loop buttons and any quick-view plugin built on the same
	// classic AJAX script.
	if ( window.jQuery ) {
		window.jQuery( document.body ).on( 'added_to_cart', function () {
			refresh().then( function () {
				if ( cfg.autoOpen ) {
					open();
				}
			} );
		} );
	}

	// WooCommerce Blocks (Product Collection block buttons, block-based
	// quick views, the mini-cart block) dispatch this as a real DOM
	// CustomEvent on document.body instead of a jQuery event.
	document.body.addEventListener( 'wc-blocks_added_to_cart', function () {
		refresh().then( function () {
			if ( cfg.autoOpen ) {
				open();
			}
		} );
	} );

	// The single-product page's own "Add to cart" form is, by default, a
	// plain full-page POST — no AJAX event fires for it at all, and a
	// variable product can ONLY be added this way (the shop loop only ever
	// shows a "Select options" link for one). Since that request re-renders
	// this same page, `class-drawer-renderer.php` can detect the add
	// server-side (via WooCommerce's own `woocommerce_add_to_cart` hook,
	// which only fires on success) and mark the drawer with this attribute
	// — no form/click interception needed, so nothing about the add-to-cart
	// flow itself is touched.
	if ( root.hasAttribute( 'data-shaped-cart-auto-open' ) ) {
		open();
	}

	syncWithServerCart();

	window.addEventListener( 'pageshow', function ( event ) {
		if ( event.persisted ) {
			syncWithServerCart( true );
		}
	} );
} )();
