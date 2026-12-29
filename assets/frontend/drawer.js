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

	// Strings added in 1.0.0 come from wp.i18n (a dependency since then); the
	// fallback only covers a page whose cached markup still loads this file
	// without it.
	var __ =
		window.wp && window.wp.i18n
			? window.wp.i18n.__
			: function ( text ) {
					return text;
			  };
	var sprintf =
		window.wp && window.wp.i18n
			? window.wp.i18n.sprintf
			: function ( format, value ) {
					return format.replace( '%d', value );
			  };
	var _n =
		window.wp && window.wp.i18n
			? window.wp.i18n._n
			: function ( single, plural, number ) {
					return 1 === number ? single : plural;
			  };

	// Item keys whose details the shopper opened, and whose Edit panel is
	// open: a cart change rebuilds the list, and these keep them open.
	var openDetails = new Set();
	var openEdits = new Set();
	// Items whose Badge expand stepper is open, and each one's collapse timer.
	var openQtys = new Set();
	// Whether the shopper's last input was a key press rather than a pointer.
	var keyboardInput = false;
	var qtyTimers = {};

	// Variation switching in the Qty badge Edit panel. By item key: the
	// shopper's picks in the panel's selects and its last error, kept across
	// rebuilds and dropped on Close (`{ values: { attribute_…: value }, error }`);
	// what the selects were built from; and the lines whose swap is on its way.
	var editDrafts = new Map();
	var editModels = new Map();
	var switchingKeys = new Set();
	// Fly to cart: the flights and pulses playing, and the latest cart while
	// the floating cart waits for them (paintValues()).
	var flying = 0;
	var heldCart = null;
	// The free shipping tooltip: shown for 3s after an add, once the new
	// amount is painted and any flight has landed (showAddedTip()).
	var tipDue = false;
	var tipTimer = null;
	// The latest Store API cart items by key, or null while the page still
	// shows the server's render; then the cart read for the first Edit.
	var cartItems = null;
	var cartRead = null;
	// Each parent product's options, read once per page view.
	var productOptionsCache = new Map();
	// A variation select to focus once its rebuilt panel has its selects.
	var pendingEditFocus = null;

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
		var url = storeUrl( path );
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
					var error = new Error( ( data && data.message ) || cfg.i18n.error );
					// Set only for an error the server answered with.
					error.code = ( data && data.code ) || 'error';
					throw error;
				}
				return data;
			} );
		} );
	}

	/**
	 * A Store API URL. `path` may carry a query string, which joins with `&`
	 * when the root already has one (plain permalinks: `?rest_route=…`).
	 *
	 * @param {string} path Path relative to storeApiRoot, e.g. 'products?parent=12'.
	 * @return {string}
	 */
	function storeUrl( path ) {
		var base = cfg.storeApiRoot || '/wp-json/wc/store/v1/';
		return base + ( base.indexOf( '?' ) >= 0 ? path.replace( '?', '&' ) : path );
	}

	/**
	 * Read a Store API route without counting as a cart request: unlike
	 * storeApi(), it leaves requestSeq alone, so a background resync that
	 * started before it still paints.
	 *
	 * @param {string} path Path relative to storeApiRoot.
	 * @return {Promise<Object>} Parsed JSON response.
	 */
	function storeRead( path ) {
		return fetch( storeUrl( path ), {
			credentials: 'same-origin',
			cache: 'no-store',
			// The cart's variation_switch data is only worked out for the drawer.
			headers: { 'X-Shaped-Cart': '1' },
		} ).then( function ( response ) {
			if ( ! response.ok ) {
				throw new Error( cfg.i18n.error );
			}
			return response.json();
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
		var symbolSpan = '<span class="woocommerce-Price-currencySymbol" translate="no" dir="auto">' + escapeHtml( symbol ) + '</span>';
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
	 * The subtotal as WC_Cart::get_cart_subtotal() prints it: the Store API's
	 * `total_items` is always without tax, so add the tax when the store
	 * shows prices with it, and the "(incl. tax)" / "(ex. tax)" label
	 * WooCommerce adds while the cart has tax (Assets::subtotal_tax_display()).
	 *
	 * @param {Object} totals Store API `totals`.
	 * @return {string}
	 */
	function subtotalHtml( totals ) {
		var display = cfg.subtotalTax || {};
		var tax = parseInt( totals.total_items_tax, 10 ) || 0;
		var amount = ( parseInt( totals.total_items, 10 ) || 0 ) + ( display.withTax ? tax : 0 );
		var html = wcPriceHtml( amount, totals );

		if ( display.label && tax > 0 ) {
			html += ' <small class="tax_label">' + escapeHtml( display.label ) + '</small>';
		}
		return html;
	}

	/**
	 * A coupon row's discount, with its tax when the store shows prices with
	 * tax, as WooCommerce's own cart totals do.
	 *
	 * @param {Object} coupon Store API cart coupon.
	 * @return {number} Minor units.
	 */
	function couponDiscount( coupon ) {
		var tax = ( cfg.subtotalTax || {} ).withTax ? parseInt( coupon.totals.total_discount_tax, 10 ) || 0 : 0;
		return ( parseInt( coupon.totals.total_discount, 10 ) || 0 ) + tax;
	}

	/**
	 * The Total row's savings text, as Drawer_Renderer::savings_label_markup()
	 * builds it: the label with each {saving_amount} filled in, the amount
	 * after a label without one, or the amount alone.
	 *
	 * @param {number} amount Savings in minor units.
	 * @param {Object} totals Store API `totals`, for the currency.
	 * @return {string} The markup.
	 */
	function savingsHtml( amount, totals ) {
		var price = wcPriceHtml( amount, totals );
		var label = String( cfg.savingsLabel || '' ).trim();
		if ( ! label ) {
			return price;
		}
		var parts = label.split( '{saving_amount}' );
		return 1 === parts.length ? escapeHtml( label ) + ' ' + price : parts.map( escapeHtml ).join( price );
	}

	/**
	 * Paint the cart's counts and amounts wherever the page shows them: the
	 * drawer's rows, the menu cart and the floating cart. While Fly to cart
	 * plays, the floating cart keeps its values and paints after the pulse
	 * (flyDone()), all at once: count, "2 items", total and thumbnails.
	 *
	 * @param {Object}  cart         Store API `/cart` response.
	 * @param {boolean} [bubbleOnly] Paint the floating cart only.
	 */
	function paintValues( cart, bubbleOnly ) {
		var count = cart.items_count || 0;
		var each = function ( selector, paint ) {
			document.querySelectorAll( selector ).forEach( function ( el ) {
				var inBubble = !! el.closest( '.shaped-cart-bubble' );
				if ( bubbleOnly ? inBubble : ! inBubble || ! flying ) {
					paint( el );
				}
			} );
		};
		if ( flying && ! bubbleOnly ) {
			heldCart = cart;
		}

		each( '[data-shaped-cart-count]', function ( el ) {
			el.textContent = String( count );
		} );
		each( '[data-shaped-cart-items]', function ( el ) {
			/* translators: %d: number of items in the cart. */
			el.textContent = sprintf( _n( '%d item', '%d items', count, 'reno-cart' ), count );
		} );
		each( '[data-shaped-cart-thumbs]', function ( el ) {
			paintStackThumbs( el, cart.items );
		} );
		each( '[data-shaped-cart-subtotal], [data-shaped-cart-total]', function ( el ) {
			el.innerHTML = subtotalHtml( cart.totals );
		} );
		each( '[data-shaped-cart-grand-total], [data-shaped-cart-checkout-total]', function ( el ) {
			el.innerHTML = wcPriceHtml( cart.totals.total_price, cart.totals );
		} );
		each( '[data-shaped-cart-savings]', function ( el ) {
			var ext = cart.extensions && cart.extensions[ 'shaped-cart' ];
			var savings = ext ? parseInt( ext.savings, 10 ) || 0 : 0;
			el.innerHTML = savings > 0 ? savingsHtml( savings, cart.totals ) : '';
			el.hidden = savings <= 0;
		} );
		each( '.shaped-cart-bubble', function ( bubble ) {
			if ( bubble.dataset.hideEmpty === '1' ) {
				bubble.style.display = count === 0 ? 'none' : '';
			}
		} );
		each( '[data-shaped-cart-ring]', function ( ring ) {
			paintRing( ring, cart );
		} );
	}

	/**
	 * The Product stack's thumbnails: the first four lines' images, then
	 * "+N" for the other lines (Triggers::stack_thumbs()). Rebuilt only when
	 * they change, so a quantity change doesn't reload the images.
	 *
	 * @param {Element}       el    The `[data-shaped-cart-thumbs]` element.
	 * @param {Array<Object>} items Store API cart items.
	 */
	function paintStackThumbs( el, items ) {
		var srcs = items.slice( 0, 4 ).map( function ( item ) {
			return item.images && item.images[ 0 ] && item.images[ 0 ].thumbnail ? item.images[ 0 ].thumbnail : cfg.noImageSrc || '';
		} );
		var more = items.length > 4 ? '+' + ( items.length - 4 ) : '';
		var shown = Array.prototype.map.call( el.querySelectorAll( 'img' ), function ( img ) {
			return img.getAttribute( 'src' );
		} );
		var moreEl = el.querySelector( '.shaped-cart-bubble__more' );

		if ( shown.join( '\n' ) === srcs.join( '\n' ) && ( moreEl ? moreEl.textContent : '' ) === more ) {
			return;
		}

		var html = '';
		srcs.forEach( function ( src ) {
			html += '<img class="shaped-cart-bubble__thumb" src="' + escapeHtml( src ) + '" alt="" decoding="async">';
		} );
		if ( more ) {
			html += '<span class="shaped-cart-bubble__more" dir="ltr">' + more + '</span>';
		}
		el.innerHTML = html;
	}

	/**
	 * Rebuild the drawer's item list, subtotal, coupons, and every trigger's
	 * count badge from a Store API cart response.
	 *
	 * @param {Object}  cart     Store API `/cart` response.
	 * @param {boolean} [silent] Skip the live-region announcement.
	 */
	function paintCart( cart, silent ) {
		paintValues( cart );
		paintFreeShipping( cart );

		cartItems = new Map();
		cart.items.forEach( function ( item ) {
			cartItems.set( item.key, item );
		} );
		cartRead = null;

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

		var keys = cart.items.map( function ( item ) {
			return item.key;
		} );
		[ openDetails, openEdits, openQtys, switchingKeys ].forEach( function ( set ) {
			set.forEach( function ( key ) {
				if ( keys.indexOf( key ) < 0 ) {
					set.delete( key );
				}
			} );
		} );
		[ editDrafts, editModels ].forEach( function ( map ) {
			map.forEach( function ( value, key ) {
				if ( keys.indexOf( key ) < 0 ) {
					map.delete( key );
				}
			} );
		} );

		var focused = focusedItemControl();
		var html = '<ul class="shaped-cart__items">';
		cart.items.forEach( function ( item ) {
			html += renderItem( item );
		} );
		html += '</ul>';
		itemsList.innerHTML = html;
		openEdits.forEach( function ( key ) {
			var li = itemByKey( key );
			if ( li ) {
				openEdit( li, false );
			}
		} );
		openQtys.forEach( function ( key ) {
			var li = itemByKey( key );
			var badge = li && li.querySelector( '.shaped-cart__qty--badge' );
			if ( badge ) {
				expandQty( badge, false );
			} else {
				openQtys.delete( key );
			}
		} );
		restoreItemFocus( focused );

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
					'<span class="shaped-cart__discount-amount">&minus; ' + wcPriceHtml( couponDiscount( coupon ), cart.totals ) + '</span>';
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
			announce( cart.items_count || 0 );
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
	 * The free shipping ring around the floating cart and its tooltip, from
	 * the same progress as the bar (Triggers::render_ring()). Null hides both.
	 *
	 * @param {Element} ring The `[data-shaped-cart-ring]` element.
	 * @param {Object}  cart Store API `/cart` response.
	 */
	function paintRing( ring, cart ) {
		var progress = ( ( cart.extensions && cart.extensions[ 'shaped-cart' ] ) || {} ).free_shipping;
		var tip = ring.parentNode.querySelector( '[data-shaped-cart-tip]' );

		ring.hidden = ! progress;
		if ( tip ) {
			tip.hidden = ! progress;
		}
		if ( ! progress ) {
			// The button's aria-describedby still reads a hidden tooltip.
			if ( tip ) {
				tip.textContent = '';
			}
			return;
		}

		var percent = progress.reached ? 100 : Math.max( 0, Math.min( 100, Number( progress.percent ) || 0 ) );
		ring.querySelector( '.shaped-cart-bubble__ring-fill' ).setAttribute( 'stroke-dashoffset', String( Math.round( ( 100 - percent ) * 100 ) / 100 ) );

		if ( tip ) {
			var labels = cfg.freeShipping || {};
			var text = plainText( inlineHtml( progress.reached ? labels.reachedText : labels.tipText ) );
			tip.textContent = progress.reached ? text : text.split( '{remaining_amount}' ).join( plainText( wcPriceHtml( progress.remaining, cart.totals ) ) );
		}
	}

	/**
	 * @param {string} html Markup.
	 * @return {string} Its text.
	 */
	function plainText( html ) {
		var tpl = document.createElement( 'template' );
		tpl.innerHTML = html;
		return tpl.content.textContent;
	}

	/**
	 * Cut a product name to a number of words and add "…": the same rule as
	 * Drawer_Renderer::trim_words().
	 *
	 * @param {string} text  Plain-text name.
	 * @param {number} limit Words to keep; 0 keeps the whole name.
	 * @return {string} The name as given when it has `limit` words or fewer.
	 */
	function trimWords( text, limit ) {
		limit = parseInt( limit, 10 ) || 0;
		if ( limit < 1 ) {
			return text;
		}
		var words = text.trim().split( /\s+/ );
		if ( words.length <= limit ) {
			return text;
		}
		return words.slice( 0, limit ).join( ' ' ) + '\u2026';
	}

	/**
	 * The details toggle's label: "Details ▾" or "Hide details ▴".
	 *
	 * @param {boolean} isOpen Whether the details are showing.
	 * @return {string} HTML.
	 */
	function detailsLabel( isOpen ) {
		return (
			escapeHtml( isOpen ? __( 'Hide details', 'reno-cart' ) : __( 'Details', 'reno-cart' ) ) +
			'<span aria-hidden="true"> ' +
			( isOpen ? '\u25b4' : '\u25be' ) +
			'</span>'
		);
	}

	/**
	 * The rendered item with this cart key, if any.
	 *
	 * @param {string} key Cart item key.
	 * @return {?Element} The item's `<li>`.
	 */
	function itemByKey( key ) {
		var found = null;
		itemsList.querySelectorAll( '.shaped-cart__item' ).forEach( function ( li ) {
			if ( li.getAttribute( 'data-shaped-cart-key' ) === key ) {
				found = li;
			}
		} );
		return found;
	}

	// Item controls focus can return to after a rebuild, by what marks them.
	var FOCUS_TARGETS = [
		'[data-shaped-cart-qty-decrease]',
		'[data-shaped-cart-qty-increase]',
		'.shaped-cart__qty-input',
		'.shaped-cart__qty-select',
		'[data-shaped-cart-qty-expand]',
		'[data-shaped-cart-details]',
		'[data-shaped-cart-edit]',
		'[data-shaped-cart-edit-done]',
	];

	/**
	 * Which item control has focus, so restoreItemFocus() can put it back on
	 * the same control once the list is rebuilt.
	 *
	 * @return {?Object} `{ key, selector }`, or null.
	 */
	function focusedItemControl() {
		var el = document.activeElement;
		var li = el && itemsList.contains( el ) ? el.closest( '.shaped-cart__item' ) : null;
		if ( ! li ) {
			return null;
		}
		// A variation select: its rebuilt panel gets its selects a moment later.
		if ( el.hasAttribute( 'data-shaped-cart-attribute' ) ) {
			return { key: li.getAttribute( 'data-shaped-cart-key' ), attribute: el.getAttribute( 'data-shaped-cart-attribute' ) };
		}
		for ( var i = 0; i < FOCUS_TARGETS.length; i++ ) {
			if ( el.matches( FOCUS_TARGETS[ i ] ) ) {
				return { key: li.getAttribute( 'data-shaped-cart-key' ), selector: FOCUS_TARGETS[ i ] };
			}
		}
		return null;
	}

	/**
	 * Focus the control focusedItemControl() recorded, in the rebuilt item.
	 * A − or + button that is now disabled (at the minimum or the maximum)
	 * hands focus to the quantity field beside it.
	 *
	 * @param {?Object} focused What focusedItemControl() returned.
	 */
	function restoreItemFocus( focused ) {
		var li = focused ? itemByKey( focused.key ) : null;
		if ( ! li ) {
			return;
		}
		if ( focused.attribute ) {
			// fillEditOptions() focuses it once the select is there.
			pendingEditFocus = focused;
			return;
		}
		var target = li.querySelector( focused.selector );
		if ( target && target.disabled ) {
			target = li.querySelector( '.shaped-cart__qty-input' );
		}
		if ( target ) {
			target.focus();
		}
	}

	/**
	 * Show or hide one item's details (Collapse item details).
	 *
	 * @param {Element} toggle The item's details toggle.
	 */
	function toggleDetails( toggle ) {
		var li = toggle.closest( '.shaped-cart__item' );
		var details = li.querySelector( '.shaped-cart__item-details' );
		var key = li.getAttribute( 'data-shaped-cart-key' );
		var isOpen = 'true' !== toggle.getAttribute( 'aria-expanded' );
		toggle.setAttribute( 'aria-expanded', String( isOpen ) );
		toggle.innerHTML = detailsLabel( isOpen );
		details.hidden = ! isOpen;
		if ( isOpen ) {
			openDetails.add( key );
		} else {
			openDetails.delete( key );
		}
	}

	/**
	 * Open the Qty badge layout's Edit panel on an item: the item's quantity
	 * control moves into it, beside a "Quantity" label; a line that can
	 * change its variation gets a label and select per attribute, filled in
	 * once the product's options are read (fillEditOptions()); Done is last.
	 * Nothing is printed for it on the server; after a rebuild paintCart()
	 * opens it again from openEdits, with the shopper's picks (editDrafts).
	 *
	 * @param {Element} li         The item.
	 * @param {boolean} [setFocus] Move focus into the panel.
	 */
	function openEdit( li, setFocus ) {
		var edit = li.querySelector( '[data-shaped-cart-edit]' );
		var controls = li.querySelector( '.shaped-cart__item-controls' );
		var parent = parseInt( li.getAttribute( 'data-shaped-cart-switch' ), 10 ) || 0;
		if ( ! edit || ( ! controls && ! parent ) || li.querySelector( '.shaped-cart__item-edit-panel' ) ) {
			return;
		}
		var key = li.getAttribute( 'data-shaped-cart-key' );
		var panel = document.createElement( 'div' );
		panel.className = 'shaped-cart__item-edit-panel';
		panel.id = 'shaped-cart-edit-' + key;
		panel.innerHTML =
			( controls ? '<span class="shaped-cart__item-edit-label" aria-hidden="true">' + escapeHtml( cfg.i18n.quantity ) + '</span>' : '' ) +
			( parent
				? '<p class="shaped-cart__item-edit-msg is-loading" data-shaped-cart-edit-msg="loading" role="status">' + escapeHtml( __( 'Loading options…', 'reno-cart' ) ) + '</p>' +
				  '<p class="shaped-cart__item-edit-msg is-price" data-shaped-cart-edit-msg="price" hidden></p>' +
				  '<p class="shaped-cart__item-edit-msg is-note" data-shaped-cart-edit-msg="note" role="status" hidden></p>' +
				  '<p class="shaped-cart__item-edit-msg is-error" data-shaped-cart-edit-msg="error" role="alert" hidden></p>'
				: '' ) +
			'<button type="button" class="shaped-cart__item-edit-done" data-shaped-cart-edit-done>' + escapeHtml( __( 'Done', 'reno-cart' ) ) + '</button>';
		if ( controls ) {
			panel.insertBefore( controls, panel.firstChild.nextSibling );
		}
		li.querySelector( '.shaped-cart__item-links' ).insertAdjacentElement( 'afterend', panel );

		edit.setAttribute( 'aria-expanded', 'true' );
		edit.setAttribute( 'aria-controls', panel.id );
		edit.textContent = __( 'Close', 'reno-cart' );
		openEdits.add( key );
		paintEditState( li );

		if ( parent ) {
			loadEditOptions( key, parent, setFocus && ! controls );
		}
		if ( setFocus && controls ) {
			// The first of these in the control: the number field, the
			// dropdown, or the Badge expand chip.
			controls.querySelector( '.shaped-cart__qty-input, .shaped-cart__qty-select, .shaped-cart__qty-chip' ).focus();
		}
	}

	/**
	 * Close an item's Edit panel, putting its quantity control back. The
	 * shopper's variation picks are dropped. Not while its swap is on its way.
	 *
	 * @param {Element} li           The item.
	 * @param {boolean} [focusEdit]  Return focus to the Edit link.
	 */
	function closeEdit( li, focusEdit ) {
		var panel = li.querySelector( '.shaped-cart__item-edit-panel' );
		var edit = li.querySelector( '[data-shaped-cart-edit]' );
		var key = li.getAttribute( 'data-shaped-cart-key' );
		if ( ! panel || ! edit || switchingKeys.has( key ) ) {
			return;
		}
		var controls = panel.querySelector( '.shaped-cart__item-controls' );
		if ( controls ) {
			li.querySelector( '.shaped-cart__item-body' ).insertBefore( controls, li.querySelector( '.shaped-cart__item-qty-text' ) );
		}
		panel.remove();

		edit.setAttribute( 'aria-expanded', 'false' );
		edit.removeAttribute( 'aria-controls' );
		edit.textContent = __( 'Edit', 'reno-cart' );
		openEdits.delete( key );
		editDrafts.delete( key );
		editModels.delete( key );

		if ( focusEdit ) {
			edit.focus();
		}
	}

	/**
	 * Read what an Edit panel's variation selects need, then fill them in:
	 * the line's switch data and the parent product's options.
	 *
	 * @param {string}  key        Cart item key.
	 * @param {number}  parent     Parent product id.
	 * @param {boolean} focusFirst Focus the first select once it's there.
	 */
	function loadEditOptions( key, parent, focusFirst ) {
		Promise.all( [ lineSwitch( key ), productOptions( parent ) ] )
			.then( function ( results ) {
				fillEditOptions( key, results[ 0 ], results[ 1 ], focusFirst );
			} )
			.catch( function () {
				var li = itemByKey( key );
				var panel = li && li.querySelector( '.shaped-cart__item-edit-panel' );
				if ( panel ) {
					setEditMsg( panel, 'loading', '' );
					setEditMsg( panel, 'error', escapeHtml( __( 'Couldn\'t load the options. Please try again.', 'reno-cart' ) ) );
				}
			} );
	}

	/**
	 * A line's switch data (Drawer_Renderer::variation_switch()) and the
	 * cart's items, from the latest Store API cart. A page still showing the
	 * server's render reads the cart once for it, without repainting; a line
	 * that cart no longer has means the page is stale, so it's refreshed.
	 *
	 * @param {string} key Cart item key.
	 * @return {Promise<Object>} `{ data, items }`; `data` is null when the line can't switch.
	 */
	function lineSwitch( key ) {
		if ( cartItems ) {
			return Promise.resolve( switchOf( cartItems.get( key ), Array.from( cartItems.values() ) ) );
		}
		if ( ! cartRead ) {
			cartRead = storeRead( 'cart' ).catch( function ( err ) {
				cartRead = null;
				throw err;
			} );
		}
		return cartRead.then( function ( cart ) {
			var line = cart.items.filter( function ( item ) {
				return item.key === key;
			} )[ 0 ];
			if ( ! line ) {
				refresh();
			}
			return switchOf( line, cart.items );
		} );
	}

	/**
	 * @param {?Object} item  Store API cart item.
	 * @param {Array}   items Every Store API cart item.
	 * @return {Object} `{ data, items }`.
	 */
	function switchOf( item, items ) {
		var extension = item && item.extensions && item.extensions[ 'shaped-cart' ];
		return { data: ( extension && extension.variation_switch ) || null, items: items };
	}

	/**
	 * A variable product's options, read once per page view: its variation
	 * attributes and terms, and each visible variation with its attribute
	 * values (null for "Any") and, for the first 100, its stock, maximum and
	 * price. Two Store API reads, side by side.
	 *
	 * @param {number} parent Parent product id.
	 * @return {Promise<Object>} `{ attributes, variations: [ { id, attributes, product } ] }`.
	 */
	function productOptions( parent ) {
		if ( ! productOptionsCache.has( parent ) ) {
			productOptionsCache.set(
				parent,
				Promise.all( [
					storeRead( 'products/' + parent ),
					storeRead( 'products?parent=' + parent + '&type=variation&per_page=100' ),
				] )
					.then( function ( results ) {
						var details = {};
						results[ 1 ].forEach( function ( variation ) {
							details[ variation.id ] = variation;
						} );
						return {
							attributes: ( results[ 0 ].attributes || [] ).filter( function ( attribute ) {
								return attribute.has_variations;
							} ),
							variations: ( results[ 0 ].variations || [] ).map( function ( variation ) {
								return { id: variation.id, attributes: variation.attributes || [], product: details[ variation.id ] || null };
							} ),
						};
					} )
					.catch( function ( err ) {
						productOptionsCache.delete( parent );
						throw err;
					} )
			);
		}
		return productOptionsCache.get( parent );
	}

	/**
	 * What an Edit panel's selects show: each variation attribute of the
	 * line, matched to the Store API product's attribute (by taxonomy, or by
	 * name for a custom one), with its options and the line's current value.
	 * Null when the two don't match.
	 *
	 * @param {Object} data    The line's switch data.
	 * @param {Object} options productOptions() for its parent.
	 * @return {?Object} `{ parent, attributes: [ { key, name, current, options } ], variations }`.
	 */
	function editModel( data, options ) {
		var attributes = [];
		for ( var i = 0; i < data.attributes.length; i++ ) {
			var attribute = data.attributes[ i ];
			var name = decodeEntities( attribute.name );
			var match = options.attributes.filter( function ( candidate ) {
				return candidate.taxonomy ? 'attribute_' + candidate.taxonomy === attribute.key : decodeEntities( candidate.name ) === name;
			} )[ 0 ];
			if ( ! match ) {
				return null;
			}
			var current = decodeEntities( attribute.value );
			var choices = ( match.terms || [] ).map( function ( term ) {
				return { value: decodeEntities( term.slug ), label: decodeEntities( term.name ) };
			} );
			// A value the product no longer offers still shows as the current one.
			if ( current && ! choices.some( function ( choice ) {
				return choice.value === current;
			} ) ) {
				choices.unshift( { value: current, label: current } );
			}
			attributes.push( { key: attribute.key, name: name, apiName: decodeEntities( match.name ), current: current, options: choices } );
		}
		return { parent: data.parent, attributes: attributes, variations: options.variations };
	}

	/**
	 * The first variation that has these attribute values, an "Any"
	 * attribute (null) taking every value. WooCommerce matches the same way.
	 *
	 * @param {Object} model  editModel().
	 * @param {Object} values Values by attribute key.
	 * @return {?Object} The variation, or null.
	 */
	function findVariation( model, values ) {
		return (
			model.variations.filter( function ( variation ) {
				return model.attributes.every( function ( attribute ) {
					var value = variationValue( variation, attribute );
					return null === value || value === values[ attribute.key ];
				} );
			} )[ 0 ] || null
		);
	}

	/**
	 * A variation's value for an attribute, or null for "Any".
	 *
	 * @param {Object} variation A model variation.
	 * @param {Object} attribute A model attribute.
	 * @return {?string} The value, or null.
	 */
	function variationValue( variation, attribute ) {
		var own = variation.attributes.filter( function ( pair ) {
			return decodeEntities( pair.name ) === attribute.apiName;
		} )[ 0 ];
		return own && null !== own.value && '' !== own.value ? decodeEntities( own.value ) : null;
	}

	/**
	 * Whether some variation has this value for the attribute, whatever the
	 * other picks are.
	 *
	 * @param {Object} model     editModel().
	 * @param {Object} attribute A model attribute.
	 * @param {string} value     The value.
	 * @return {boolean} Whether a variation has it.
	 */
	function valueExists( model, attribute, value ) {
		return model.variations.some( function ( variation ) {
			var own = variationValue( variation, attribute );
			return null === own || own === value;
		} );
	}

	/**
	 * The picks after the shopper chose a value no variation has with the
	 * other picks: the other selects move to a variation that has it, the
	 * one keeping most of them, then one in stock, then the first. So every
	 * variation is one pick away, however few combinations the product has.
	 *
	 * @param {Object} model  editModel().
	 * @param {Object} values The picks, with the new one.
	 * @param {string} key    The attribute just picked.
	 * @return {Object} `{ values, moved }`: the picks, and the attributes
	 *                  that moved.
	 */
	function fitPicks( model, values, key ) {
		if ( findVariation( model, values ) ) {
			return { values: values, moved: [] };
		}
		var picked = model.attributes.filter( function ( attribute ) {
			return attribute.key === key;
		} )[ 0 ];
		var best = null;
		var bestScore = -1;
		model.variations.forEach( function ( variation ) {
			var own = picked ? variationValue( variation, picked ) : null;
			if ( null !== own && own !== values[ key ] ) {
				return;
			}
			var kept = model.attributes.filter( function ( attribute ) {
				var value = variationValue( variation, attribute );
				return attribute.key !== key && ( null === value || value === values[ attribute.key ] );
			} ).length;
			var product = variation.product;
			var score = kept * 2 + ( product && product.is_in_stock && product.is_purchasable ? 1 : 0 );
			if ( score > bestScore ) {
				best = variation;
				bestScore = score;
			}
		} );

		var next = Object.assign( {}, values );
		var moved = [];
		if ( best ) {
			model.attributes.forEach( function ( attribute ) {
				var value = variationValue( best, attribute );
				if ( attribute.key !== key && null !== value && value !== next[ attribute.key ] ) {
					next[ attribute.key ] = value;
					moved.push( attribute );
				}
			} );
		}
		return { values: next, moved: moved };
	}

	/**
	 * The line's current values, by attribute key.
	 *
	 * @param {Object} model editModel().
	 * @return {Object}
	 */
	function currentValues( model ) {
		var values = {};
		model.attributes.forEach( function ( attribute ) {
			values[ attribute.key ] = attribute.current;
		} );
		return values;
	}

	/**
	 * Whether the shopper's picks differ from the line's current values.
	 *
	 * @param {Object} model editModel().
	 * @param {Object} draft The panel's editDrafts entry.
	 * @return {boolean}
	 */
	function draftChanged( model, draft ) {
		return model.attributes.some( function ( attribute ) {
			return draft.values[ attribute.key ] !== attribute.current;
		} );
	}

	/**
	 * Fill an open Edit panel's variation selects, pre-filled with the
	 * shopper's picks or the line's current values.
	 *
	 * @param {string}  key        Cart item key.
	 * @param {Object}  line       lineSwitch().
	 * @param {Object}  options    productOptions().
	 * @param {boolean} focusFirst Focus the first select.
	 */
	function fillEditOptions( key, line, options, focusFirst ) {
		var li = itemByKey( key );
		var panel = li && li.querySelector( '.shaped-cart__item-edit-panel' );
		if ( ! panel || panel.querySelector( '[data-shaped-cart-attribute]' ) ) {
			return;
		}
		setEditMsg( panel, 'loading', '' );

		var model = line.data ? editModel( line.data, options ) : null;
		if ( ! model ) {
			// Nothing to switch after all: the panel keeps the quantity only.
			return;
		}
		model.items = line.items;
		editModels.set( key, model );

		var draft = editDrafts.get( key );
		if ( ! draft ) {
			draft = { values: currentValues( model ), error: '' };
			editDrafts.set( key, draft );
		}

		var html = '';
		model.attributes.forEach( function ( attribute, i ) {
			var id = panel.id + '-' + i;
			html +=
				'<label class="shaped-cart__item-edit-label" for="' + escapeHtml( id ) + '">' + escapeHtml( attribute.name ) + '</label>' +
				'<span class="shaped-cart__item-edit-select">' +
				'<select id="' + escapeHtml( id ) + '" class="shaped-cart__item-variation-select" data-shaped-cart-attribute="' + escapeHtml( attribute.key ) + '">' +
				attribute.options
					.map( function ( choice ) {
						return '<option value="' + escapeHtml( choice.value ) + '"' + ( choice.value === draft.values[ attribute.key ] ? ' selected' : '' ) + '>' + escapeHtml( choice.label ) + '</option>';
					} )
					.join( '' ) +
				'</select>' +
				'</span>';
		} );
		panel.querySelector( '[data-shaped-cart-edit-msg="price"]' ).insertAdjacentHTML( 'beforebegin', html );
		paintEditState( li );

		var focusAttribute = pendingEditFocus && pendingEditFocus.key === key ? pendingEditFocus.attribute : null;
		if ( focusAttribute || focusFirst ) {
			pendingEditFocus = null;
			var selects = panel.querySelectorAll( '[data-shaped-cart-attribute]' );
			var target = selects[ 0 ];
			selects.forEach( function ( select ) {
				if ( select.getAttribute( 'data-shaped-cart-attribute' ) === focusAttribute ) {
					target = select;
				}
			} );
			if ( target ) {
				target.focus();
			}
		}
	}

	/**
	 * Show or hide one of an Edit panel's message lines.
	 *
	 * @param {Element} panel The panel.
	 * @param {string}  name  'loading', 'price', 'note' or 'error'.
	 * @param {string}  html  Escaped HTML; empty hides the line.
	 */
	function setEditMsg( panel, name, html ) {
		var msg = panel.querySelector( '[data-shaped-cart-edit-msg="' + name + '"]' );
		if ( ! msg ) {
			return;
		}
		if ( 'loading' === name && ! html ) {
			msg.remove();
			return;
		}
		if ( msg.innerHTML !== html ) {
			msg.innerHTML = html;
		}
		msg.hidden = ! html;
	}

	/**
	 * Bring an open Edit panel up to date with the shopper's picks: the
	 * selects showing them; options no variation has disabled, the line's
	 * own never; the price line when the picked variation costs something
	 * else; a note naming the selects a pick moved, and a stock note that
	 * blocks Done; the last error; and while the swap is on its way,
	 * "Updating…" on Done with the rest of the line locked.
	 *
	 * @param {Element} li The item.
	 */
	function paintEditState( li ) {
		var key = li.getAttribute( 'data-shaped-cart-key' );
		var panel = li.querySelector( '.shaped-cart__item-edit-panel' );
		if ( ! panel ) {
			return;
		}
		var busy = switchingKeys.has( key );
		var model = editModels.get( key );
		var draft = editDrafts.get( key );
		var blocked = false;
		var notes = [];
		var price = '';

		if ( model && draft ) {
			panel.querySelectorAll( '[data-shaped-cart-attribute]' ).forEach( function ( select ) {
				var attributeKey = select.getAttribute( 'data-shaped-cart-attribute' );
				var attribute = model.attributes.filter( function ( candidate ) {
					return candidate.key === attributeKey;
				} )[ 0 ];
				if ( ! attribute ) {
					return;
				}
				Array.prototype.forEach.call( select.options, function ( option ) {
					option.disabled = option.value !== attribute.current && ! valueExists( model, attribute, option.value );
				} );
				if ( select.value !== draft.values[ attributeKey ] ) {
					select.value = draft.values[ attributeKey ];
				}
			} );

			notes = ( draft.moved || [] ).map( function ( attribute ) {
				var value = draft.values[ attribute.key ];
				var choice = attribute.options.filter( function ( candidate ) {
					return candidate.value === value;
				} )[ 0 ];
				/* translators: 1: attribute name, e.g. Size. 2: the value it changed to, e.g. M. */
				return __( '%1$s changed to %2$s.', 'reno-cart' )
					.replace( '%1$s', attribute.name )
					.replace( '%2$s', choice ? choice.label : value );
			} );

			if ( draftChanged( model, draft ) ) {
				var variation = findVariation( model, draft.values );
				var product = variation && variation.product;
				blocked = ! variation;
				if ( product ) {
					var available = product.is_in_stock && product.is_purchasable ? availableQuantity( model, key, variation.id, product ) : 0;
					if ( available < 1 ) {
						notes.push( __( 'This option is out of stock.', 'reno-cart' ) );
						blocked = true;
					} else if ( available < ( parseInt( li.getAttribute( 'data-shaped-cart-qty' ), 10 ) || 1 ) ) {
						/* translators: %d: how many of the option are left. */
						notes.push( sprintf( __( 'Only %d left in stock.', 'reno-cart' ), available ) );
						blocked = true;
					}
					var was = currentPrice( model, key );
					if ( product.prices && null !== was && parseInt( product.prices.price, 10 ) !== was ) {
						/* translators: %s: the option's price. */
						price = escapeHtml( __( '%s each', 'reno-cart' ) ).replace( '%s', wcPriceHtml( product.prices.price, product.prices ) );
					}
				}
			}
		}

		setEditMsg( panel, 'price', price );
		setEditMsg( panel, 'note', escapeHtml( notes.join( ' ' ) ) );
		setEditMsg( panel, 'error', draft && draft.error && ! busy ? escapeHtml( draft.error ) : '' );
		panel.querySelectorAll( '[data-shaped-cart-attribute]' ).forEach( function ( select ) {
			select.disabled = busy;
		} );

		// aria-disabled rather than disabled: a disabled button would drop
		// focus to the page while the shopper waits on it.
		var done = panel.querySelector( '[data-shaped-cart-edit-done]' );
		done.textContent = busy ? __( 'Updating…', 'reno-cart' ) : __( 'Done', 'reno-cart' );
		toggleAttribute( done, 'aria-busy', busy );
		toggleAttribute( done, 'aria-disabled', busy || blocked );

		// The rest of the line waits for the swap: its key is about to change.
		li.querySelectorAll( 'button, input, select' ).forEach( function ( control ) {
			if ( control === done || control.hasAttribute( 'data-shaped-cart-attribute' ) || control.hasAttribute( 'data-shaped-cart-details' ) ) {
				return;
			}
			if ( busy && ! control.disabled ) {
				control.disabled = true;
				control.setAttribute( 'data-shaped-cart-locked', '' );
			} else if ( ! busy && control.hasAttribute( 'data-shaped-cart-locked' ) ) {
				control.disabled = false;
				control.removeAttribute( 'data-shaped-cart-locked' );
			}
		} );
	}

	/**
	 * Set an attribute to "true", or remove it.
	 *
	 * @param {Element} el   Element.
	 * @param {string}  name Attribute name.
	 * @param {boolean} on   Whether to set it.
	 */
	function toggleAttribute( el, name, on ) {
		if ( on ) {
			el.setAttribute( name, 'true' );
		} else {
			el.removeAttribute( name );
		}
	}

	/**
	 * How many of a variation the line could hold: its add-to-cart maximum
	 * (stock, or a purchase limit) less what other lines already hold. The
	 * Store API maximum leaves the cart out.
	 *
	 * @param {Object} model     editModel().
	 * @param {string} key       The line's key.
	 * @param {number} id        Variation id.
	 * @param {Object} product   The variation's Store API product.
	 * @return {number}
	 */
	function availableQuantity( model, key, id, product ) {
		var maximum = product.add_to_cart && product.add_to_cart.maximum ? parseInt( product.add_to_cart.maximum, 10 ) : Infinity;
		var held = 0;
		( model.items || [] ).forEach( function ( item ) {
			if ( item.key !== key && item.id === id ) {
				held += parseInt( item.quantity, 10 ) || 0;
			}
		} );
		return maximum - held;
	}

	/**
	 * The line's unit price in the same terms as the Store API product
	 * prices (the shop's tax display): its current variation's, else the
	 * cart's own.
	 *
	 * @param {Object} model editModel().
	 * @param {string} key   The line's key.
	 * @return {?number} Minor units, or null when unknown.
	 */
	function currentPrice( model, key ) {
		var variation = findVariation( model, currentValues( model ) );
		if ( variation && variation.product && variation.product.prices ) {
			return parseInt( variation.product.prices.price, 10 );
		}
		var line = ( model.items || [] ).filter( function ( item ) {
			return item.key === key;
		} )[ 0 ];
		return line && line.prices ? parseInt( line.prices.price, 10 ) : null;
	}

	/**
	 * Done in an Edit panel: swap the line to the picked variation through
	 * the Store API's cart/extensions route (Variation_Switch), or just close
	 * the panel when nothing was picked. The swap closes the panel and puts
	 * focus on the line's Edit link (the line's key changes); a failure keeps
	 * it open with the reason.
	 *
	 * @param {Element} li The item.
	 */
	function submitEdit( li ) {
		var key = li.getAttribute( 'data-shaped-cart-key' );
		var done = li.querySelector( '[data-shaped-cart-edit-done]' );
		if ( switchingKeys.has( key ) || ( done && 'true' === done.getAttribute( 'aria-disabled' ) ) ) {
			return;
		}
		var model = editModels.get( key );
		var draft = editDrafts.get( key );
		if ( ! model || ! draft || ! draftChanged( model, draft ) ) {
			closeEdit( li, true );
			return;
		}

		draft.error = '';
		switchingKeys.add( key );
		paintEditState( li );

		storeApi( 'cart/extensions', {
			namespace: 'shaped-cart',
			data: {
				action: 'switch_variation',
				key: key,
				variation: model.attributes.map( function ( attribute ) {
					return { attribute: attribute.key, value: draft.values[ attribute.key ] };
				} ),
			},
		} )
			.then( function ( cart ) {
				switchingKeys.delete( key );
				var extension = ( cart.extensions && cart.extensions[ 'shaped-cart' ] ) || {};
				var newKey = extension.switched && extension.switched.from === key ? extension.switched.to : key;
				openEdits.delete( key );
				editDrafts.delete( key );
				editModels.delete( key );
				if ( openDetails.has( key ) ) {
					openDetails.add( newKey );
				}
				renderCart( cart );
				var swapped = itemByKey( newKey );
				var edit = swapped && swapped.querySelector( '[data-shaped-cart-edit]' );
				if ( edit ) {
					edit.focus();
				}
			} )
			.catch( function ( err ) {
				switchingKeys.delete( key );
				// WooCommerce's own reason when the server gave one.
				draft.error = err.code && 'error' !== err.code ? decodeEntities( err.message ) : __( 'Couldn\'t update this item. Please try again.', 'reno-cart' );
				var again = itemByKey( key );
				if ( again ) {
					paintEditState( again );
				}
				// Read the cart again, as the other cart actions do on a
				// failure: the line may be gone (removed in another tab), or
				// the swap may have gone through with only the response lost.
				// A refused swap left the cart as it was, so the rebuild draws
				// the same line with its panel, picks and error.
				refresh().catch( function () {} );
			} );
	}

	/**
	 * A line's quantity limits from the Store API item (`quantity_limits`, the
	 * WooCommerce call Drawer_Renderer::qty_limits() makes), as integers.
	 *
	 * @param {Object} item Store API cart item.
	 * @return {Object} `{ minimum, maximum, multiple_of, editable }`.
	 */
	function qtyLimits( item ) {
		var limits = item.quantity_limits || {};
		var step = Math.max( 1, parseInt( limits.multiple_of, 10 ) || 1 );
		var minimum = Math.max( 1, parseInt( limits.minimum, 10 ) || 1 );
		return {
			minimum: minimum,
			maximum: Math.max( minimum, parseInt( limits.maximum, 10 ) || 9999 ),
			multiple_of: step,
			editable: false !== limits.editable,
		};
	}

	/**
	 * The quantities the dropdown style offers, as
	 * Drawer_Renderer::qty_options() lists them.
	 *
	 * @param {Object} limits   From qtyLimits().
	 * @param {number} quantity Current quantity.
	 * @return {number[]}
	 */
	function qtyOptions( limits, quantity ) {
		var step = limits.multiple_of;
		var top = Math.min( limits.maximum, Math.max( limits.minimum + 9 * step, quantity ) );
		var options = [];
		for ( var value = limits.minimum; value <= top; value += step ) {
			options.push( value );
		}
		if ( options.indexOf( quantity ) < 0 ) {
			options.push( quantity );
			options.sort( function ( a, b ) {
				return a - b;
			} );
		}
		return options;
	}

	/**
	 * The − / number / + stepper, as Drawer_Renderer::render_qty_stepper().
	 *
	 * @param {string} className Wrapper classes.
	 * @param {Object} limits    From qtyLimits().
	 * @param {number} quantity  Current quantity.
	 * @param {string} id        Wrapper id, '' for none; with one it starts hidden.
	 * @return {string}
	 */
	function renderQtyStepper( className, limits, quantity, id ) {
		return (
			'<div class="' + escapeHtml( className ) + '" role="group" aria-label="' + escapeHtml( cfg.i18n.quantity ) + '"' + ( id ? ' id="' + escapeHtml( id ) + '" hidden' : '' ) + '>' +
			'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-decrease aria-label="' + escapeHtml( cfg.i18n.decreaseQuantity ) + '"' + ( quantity - limits.multiple_of < limits.minimum ? ' disabled' : '' ) + '>&minus;</button>' +
			'<input type="number" inputmode="numeric" class="shaped-cart__qty-input" min="' + limits.minimum + '" max="' + limits.maximum + '" step="' + limits.multiple_of + '" value="' + quantity + '" aria-label="' + escapeHtml( cfg.i18n.quantity ) + '">' +
			'<button type="button" class="shaped-cart__qty-btn" data-shaped-cart-qty-increase aria-label="' + escapeHtml( cfg.i18n.increaseQuantity ) + '"' + ( quantity + limits.multiple_of > limits.maximum ? ' disabled' : '' ) + '>+</button>' +
			'</div>'
		);
	}

	/**
	 * The quantity control in one style: the same markup as
	 * Drawer_Renderer::render_qty_control(). The steppers share one markup
	 * and the `shaped-cart__qty--{style}` modifier decides their look.
	 * Dropdown is a select; Badge expand is a chip that opens a stepper
	 * printed hidden.
	 *
	 * @param {Object} item  Store API cart item.
	 * @param {string} style Quantity style (the qtyStyle setting).
	 * @return {string}
	 */
	function renderQty( item, style ) {
		var limits = qtyLimits( item );
		var quantity = parseInt( item.quantity, 10 );
		if ( 'dropdown' === style ) {
			var options = qtyOptions( limits, quantity ).map( function ( value ) {
				/* translators: %d: a quantity, e.g. 2. */
				var label = sprintf( __( 'Qty: %d', 'reno-cart' ), value );
				return '<option value="' + value + '"' + ( value === quantity ? ' selected' : '' ) + '>' + escapeHtml( label ) + '</option>';
			} );
			return (
				'<div class="shaped-cart__qty shaped-cart__qty--dropdown"><select class="shaped-cart__qty-select" aria-label="' + escapeHtml( cfg.i18n.quantity ) + '">' +
				options.join( '' ) +
				'</select></div>'
			);
		}
		if ( 'badge' === style ) {
			var stepperId = 'shaped-cart-qty-' + item.key;
			return (
				'<div class="shaped-cart__qty shaped-cart__qty--badge">' +
				'<button type="button" class="shaped-cart__qty-chip" data-shaped-cart-qty-expand aria-expanded="false" aria-controls="' + escapeHtml( stepperId ) + '"><span class="screen-reader-text">' + escapeHtml( __( 'Change quantity', 'reno-cart' ) ) + '</span> <span aria-hidden="true">&times;</span>' + quantity + '</button>' +
				renderQtyStepper( 'shaped-cart__qty-stepper', limits, quantity, stepperId ) +
				'</div>'
			);
		}
		return renderQtyStepper( 'shaped-cart__qty shaped-cart__qty--' + style, limits, quantity, '' );
	}

	/**
	 * (Re)start a Badge expand stepper's collapse timer: it closes 4s after
	 * the last interaction, and waits while the pointer is inside, or while
	 * focus is inside and the shopper is using the keyboard. A clicked button
	 * keeps focus, so focus alone would hold it open for mouse users.
	 *
	 * @param {string} key Cart item key.
	 */
	function armQtyTimer( key ) {
		clearTimeout( qtyTimers[ key ] );
		qtyTimers[ key ] = setTimeout( function () {
			var li = itemByKey( key );
			var badge = li && li.querySelector( '.shaped-cart__qty--badge' );
			if ( ! badge ) {
				openQtys.delete( key );
				return;
			}
			if ( badge.matches( ':hover' ) || ( keyboardInput && badge.contains( document.activeElement ) ) ) {
				armQtyTimer( key );
				return;
			}
			collapseQty( badge, false );
		}, 4000 );
	}

	/**
	 * Open a Badge expand control: the stepper replaces the chip.
	 *
	 * @param {Element}        badge      The `.shaped-cart__qty--badge` wrapper.
	 * @param {boolean|string} [setFocus] true: focus the number field (keyboard);
	 *                                    'button': focus +, or the field when +
	 *                                    is disabled (a mouse click, where a
	 *                                    text field would draw a focus ring).
	 */
	function expandQty( badge, setFocus ) {
		var chip = badge.querySelector( '[data-shaped-cart-qty-expand]' );
		var stepper = badge.querySelector( '.shaped-cart__qty-stepper' );
		var key = badge.closest( '.shaped-cart__item' ).getAttribute( 'data-shaped-cart-key' );
		chip.setAttribute( 'aria-expanded', 'true' );
		chip.hidden = true;
		stepper.hidden = false;
		openQtys.add( key );
		armQtyTimer( key );
		if ( setFocus ) {
			var increase = stepper.querySelector( '[data-shaped-cart-qty-increase]' );
			( 'button' === setFocus && ! increase.disabled ? increase : stepper.querySelector( '.shaped-cart__qty-input' ) ).focus();
		}
	}

	/**
	 * Close a Badge expand control back to its chip.
	 *
	 * @param {Element} badge       The `.shaped-cart__qty--badge` wrapper.
	 * @param {boolean} [focusChip] Return focus to the chip.
	 * @return {boolean} Whether it was open.
	 */
	function collapseQty( badge, focusChip ) {
		var chip = badge.querySelector( '[data-shaped-cart-qty-expand]' );
		var stepper = badge.querySelector( '.shaped-cart__qty-stepper' );
		if ( stepper.hidden ) {
			return false;
		}
		var key = badge.closest( '.shaped-cart__item' ).getAttribute( 'data-shaped-cart-key' );
		var hadFocus = badge.contains( document.activeElement );
		stepper.hidden = true;
		chip.hidden = false;
		chip.setAttribute( 'aria-expanded', 'false' );
		openQtys.delete( key );
		clearTimeout( qtyTimers[ key ] );
		if ( focusChip || hadFocus ) {
			chip.focus();
		}
		return true;
	}

	/**
	 * Render one cart item's markup from its Store API item object: the
	 * same slots, in the same order, as Drawer_Renderer::render_item(),
	 * which the parity spec holds the two to. The list wrapper's layout
	 * class decides with CSS which slots show.
	 *
	 * @param {Object} item Store API cart item.
	 * @return {string}
	 */
	function renderItem( item ) {
		var qty = item.quantity;
		// Server-computed (Drawer_Renderer::store_api_item_data()): the
		// low-stock text with the plugin's own threshold, and the link,
		// empty for a product hidden from the catalog.
		var extension = ( item.extensions && item.extensions[ 'shaped-cart' ] ) || {};
		var link = 'string' === typeof extension.permalink ? extension.permalink : item.permalink;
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
		// WooCommerce's "(incl. tax)" / "(ex. tax)" after the line total, as
		// the server render prints it (Drawer_Renderer::line_tax_label()).
		var lineTaxLabel = extension.tax_label ? ' <small class="tax_label">' + escapeHtml( extension.tax_label ) + '</small>' : '';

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

		// The alt falls back to the name, as WC_Product::get_image() does: the
		// image is a link, and an empty alt would leave the link unnamed.
		var image =
			item.images && item.images[ 0 ]
				? '<img src="' + escapeHtml( item.images[ 0 ].thumbnail ) + '" alt="' + escapeHtml( decodeEntities( item.images[ 0 ].alt || item.name ) ) + '" width="64" height="64">'
				: cfg.placeholder || '';
		if ( link && image ) {
			image = '<a href="' + escapeHtml( link ) + '">' + image + '</a>';
		}

		var fullName = decodeEntities( item.name );
		var shownName = trimWords( fullName, cfg.nameWords );
		// The full name is the tooltip only when the word limit cut it.
		var titleAttr = shownName !== fullName ? ' title="' + escapeHtml( fullName ) + '"' : '';
		var name = escapeHtml( shownName );
		var title = link
			? '<a class="shaped-cart__item-title" href="' + escapeHtml( link ) + '"' + titleAttr + '>' + name + '</a>'
			: '<span class="shaped-cart__item-title"' + titleAttr + '>' + name + '</span>';

		var variation = '';
		// `!== false` rather than truthy for both toggles below: a page served
		// from a full-page cache built before these keys existed carries an
		// older inline config, but the server still hands it the current
		// drawer.js — a missing key must fall back to the setting's default
		// (on), not silently switch the section off.
		if ( false !== cfg.showVariation && item.variation && item.variation.length ) {
			// Same output as Drawer_Renderer::format_variation_attributes(): empty
			// values skipped, one "Attr: Value" row per attribute.
			var parts = [];
			item.variation.forEach( function ( v ) {
				if ( '' !== String( v.value ) ) {
					parts.push(
						'<div class="shaped-cart__item-meta-row"><span class="shaped-cart__item-meta-key">' +
						escapeHtml( decodeEntities( v.attribute ) ) +
						':</span> <span class="shaped-cart__item-meta-value">' +
						escapeHtml( decodeEntities( v.value ) ) +
						'</span></div>'
					);
				}
			} );
			if ( parts.length ) {
				variation = '<div class="shaped-cart__item-meta">' + parts.join( '' ) + '</div>';
			}
		}

		var itemData = false !== cfg.showItemData ? renderItemData( item.item_data ) : '';

		// Same wrapper and toggle as Drawer_Renderer::render_item_details().
		var details = '';
		if ( variation || itemData ) {
			var detailsId = 'shaped-cart-details-' + item.key;
			if ( cfg.collapse ) {
				var detailsOpen = openDetails.has( item.key );
				details =
					'<button type="button" class="shaped-cart__item-details-toggle" data-shaped-cart-details aria-expanded="' + detailsOpen + '" aria-controls="' + escapeHtml( detailsId ) + '">' +
					detailsLabel( detailsOpen ) +
					'</button>' +
					'<div class="shaped-cart__item-details" id="' + escapeHtml( detailsId ) + '"' + ( detailsOpen ? '' : ' hidden' ) + '>' +
					variation +
					itemData +
					'</div>';
			} else {
				details = '<div class="shaped-cart__item-details">' + variation + itemData + '</div>';
			}
		}

		// Not Store API's low_stock_remaining, which uses WooCommerce's threshold.
		var stockBadge = extension.stock_badge
			? '<div class="shaped-cart__item-stock">' + escapeHtml( extension.stock_badge ) + '</div>'
			: '';

		// Same rule as Drawer_Renderer::has_qty_control(): no control when the
		// setting is off or WooCommerce won't let the quantity change.
		var controls = '';
		if ( false !== cfg.showQty && qtyLimits( item ).editable ) {
			controls = '<div class="shaped-cart__item-controls">' + renderQty( item, cfg.qtyStyle || 'bordered' ) + '</div>';
		}

		// The parent product when the line can change its variation in the
		// Edit panel (Drawer_Renderer::variation_switch(): Qty badge only).
		var switchParent = extension.variation_switch ? parseInt( extension.variation_switch.parent, 10 ) || 0 : 0;

		// Same as Drawer_Renderer::render_item_links(): "Edit" only when there
		// is a quantity control or a variation to edit.
		var links =
			'<div class="shaped-cart__item-links">' +
			( controls || switchParent
				? '<button type="button" class="shaped-cart__item-edit" data-shaped-cart-edit aria-expanded="false">' + escapeHtml( __( 'Edit', 'reno-cart' ) ) + '</button><span class="shaped-cart__item-links-sep" aria-hidden="true">&middot;</span>'
				: '' ) +
			'<button type="button" class="shaped-cart__item-link-remove" data-shaped-cart-remove>' + escapeHtml( __( 'Remove', 'reno-cart' ) ) + '</button>' +
			'</div>';

		var removeIcon = '<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg>';
		var sideRemoveIcon = 'side' === cfg.layout
			? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"></path></svg>'
			: '<svg width="16" height="16" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg>';
		var removeLabel = escapeHtml( cfg.i18n.removeItem );

		return (
			'<li class="shaped-cart__item" data-shaped-cart-key="' + escapeHtml( item.key ) + '" data-shaped-cart-qty="' + escapeHtml( item.quantity ) + '"' +
			( switchParent ? ' data-shaped-cart-switch="' + switchParent + '"' : '' ) +
			'>' +
			'<div class="shaped-cart__item-media">' +
			image +
			'<button type="button" class="shaped-cart__item-remove" data-shaped-cart-remove aria-label="' + removeLabel + '">' + removeIcon + '</button>' +
			'<span class="shaped-cart__item-qty-badge"><span class="screen-reader-text">' + escapeHtml( cfg.i18n.quantity ) + '</span> ' + escapeHtml( qty ) + '</span>' +
			'</div>' +
			'<div class="shaped-cart__item-body">' +
			title +
			details +
			stockBadge +
			controls +
			'<span class="shaped-cart__item-qty-text">' + escapeHtml( qty ) + '</span>' +
			links +
			'</div>' +
			'<div class="shaped-cart__item-price">' +
			'<div class="shaped-cart__item-price-row">' +
			regularPrice +
			'<span class="shaped-cart__item-price-current">' +
			wcPriceHtml( lineCurrent, item.prices ) +
			lineTaxLabel +
			'</span>' +
			'</div>' +
			'<span class="shaped-cart__item-unit">&times; ' + wcPriceHtml( unitCurrent, item.prices ) + ' =</span>' +
			savings +
			'</div>' +
			'<button type="button" class="shaped-cart__item-side-remove" data-shaped-cart-remove aria-label="' + removeLabel + '">' + sideRemoveIcon + '</button>' +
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
			var qtyInput = item.querySelector( '.shaped-cart__qty-input, .shaped-cart__qty-select' );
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
					// the bar and the totals (shipping and tax are in them);
					// the items stay as they are.
					paintValues( cart );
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
			// Esc in an open Badge expand stepper closes the stepper, not the drawer.
			var badge = event.target.closest && event.target.closest( '.shaped-cart__qty--badge' );
			if ( badge && collapseQty( badge, true ) ) {
				return;
			}
			close();
			return;
		}

		if ( 'Tab' !== event.key ) {
			return;
		}

		var focusable = root.querySelectorAll(
			'button, a[href], input, select, [tabindex]:not([tabindex="-1"])'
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

	document.addEventListener( 'keydown', function () {
		keyboardInput = true;
	}, true );
	document.addEventListener( 'pointerdown', function () {
		keyboardInput = false;
	}, true );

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

		var detailsToggle = event.target.closest( '[data-shaped-cart-details]' );
		if ( detailsToggle ) {
			toggleDetails( detailsToggle );
			return;
		}

		var editLink = event.target.closest( '[data-shaped-cart-edit]' );
		if ( editLink ) {
			var editItem = editLink.closest( '.shaped-cart__item' );
			if ( 'true' === editLink.getAttribute( 'aria-expanded' ) ) {
				closeEdit( editItem, true );
			} else {
				openEdit( editItem, true );
			}
			return;
		}

		if ( event.target.closest( '[data-shaped-cart-edit-done]' ) ) {
			submitEdit( event.target.closest( '.shaped-cart__item' ) );
			return;
		}

		var qtyBtn = event.target.closest( '[data-shaped-cart-qty-decrease], [data-shaped-cart-qty-increase]' );
		if ( qtyBtn ) {
			if ( qtyBtn.disabled ) {
				return;
			}
			var item = qtyBtn.closest( '.shaped-cart__item' );
			var input = item.querySelector( '.shaped-cart__qty-input' );
			var step = parseInt( input.step, 10 ) || 1;
			var next = clampQty( input, parseInt( input.value, 10 ) + ( qtyBtn.hasAttribute( 'data-shaped-cart-qty-increase' ) ? step : -step ) );
			input.value = next;
			syncQtyButtons( item, next );
			touchQty( item );
			updateItem( item.getAttribute( 'data-shaped-cart-key' ), next );
			return;
		}

		var qtyChip = event.target.closest( '[data-shaped-cart-qty-expand]' );
		if ( qtyChip ) {
			// event.detail is 0 for Enter or Space on the chip.
			expandQty( qtyChip.closest( '.shaped-cart__qty--badge' ), event.detail ? 'button' : true );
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

	/**
	 * A typed or stepped quantity kept within the number field's limits: at
	 * least `min`, at most `max`, and a multiple of `step`.
	 *
	 * @param {Element} input The quantity field.
	 * @param {number}  value The wanted quantity.
	 * @return {number}
	 */
	function clampQty( input, value ) {
		var step = parseInt( input.step, 10 ) || 1;
		var min = parseInt( input.min, 10 ) || 1;
		var max = parseInt( input.max, 10 ) || Infinity;
		var next = Math.round( ( value || min ) / step ) * step;
		return Math.min( max, Math.max( min, next ) );
	}

	/**
	 * Enable or disable an item's − and + for a quantity, as the renderers
	 * do. A focused button that becomes disabled would drop focus to the
	 * page, so the field beside it takes focus.
	 *
	 * @param {Element} item     The item.
	 * @param {number}  quantity The quantity now shown.
	 */
	function syncQtyButtons( item, quantity ) {
		var input = item.querySelector( '.shaped-cart__qty-input' );
		var step = parseInt( input.step, 10 ) || 1;
		var decrease = item.querySelector( '[data-shaped-cart-qty-decrease]' );
		var increase = item.querySelector( '[data-shaped-cart-qty-increase]' );
		[
			[ decrease, quantity - step < ( parseInt( input.min, 10 ) || 1 ) ],
			[ increase, quantity + step > ( parseInt( input.max, 10 ) || Infinity ) ],
		].forEach( function ( pair ) {
			if ( ! pair[ 0 ] ) {
				return;
			}
			if ( pair[ 1 ] && document.activeElement === pair[ 0 ] ) {
				input.focus();
			}
			pair[ 0 ].disabled = pair[ 1 ];
		} );
	}

	/**
	 * An interaction with an open Badge expand stepper restarts its timer.
	 *
	 * @param {Element} item The item.
	 */
	function touchQty( item ) {
		var key = item.getAttribute( 'data-shaped-cart-key' );
		if ( openQtys.has( key ) ) {
			armQtyTimer( key );
		}
	}

	document.addEventListener( 'change', function ( event ) {
		var item = event.target.closest( '.shaped-cart__item' );
		if ( ! item ) {
			return;
		}
		if ( event.target.hasAttribute( 'data-shaped-cart-attribute' ) ) {
			// A variation pick only changes the panel's draft; Done applies it.
			var itemKey = item.getAttribute( 'data-shaped-cart-key' );
			var attributeKey = event.target.getAttribute( 'data-shaped-cart-attribute' );
			var draft = editDrafts.get( itemKey );
			var model = editModels.get( itemKey );
			if ( draft ) {
				draft.values[ attributeKey ] = event.target.value;
				draft.moved = [];
				if ( model ) {
					// No variation has the pick with the others: move them.
					var fit = fitPicks( model, draft.values, attributeKey );
					draft.values = fit.values;
					draft.moved = fit.moved;
				}
				draft.error = '';
				paintEditState( item );
			}
			return;
		}
		if ( event.target.classList.contains( 'shaped-cart__qty-select' ) ) {
			updateItem( item.getAttribute( 'data-shaped-cart-key' ), parseInt( event.target.value, 10 ) );
			return;
		}
		if ( ! event.target.classList.contains( 'shaped-cart__qty-input' ) ) {
			return;
		}
		var next = clampQty( event.target, parseInt( event.target.value, 10 ) );
		event.target.value = next;
		syncQtyButtons( item, next );
		touchQty( item );
		updateItem( item.getAttribute( 'data-shaped-cart-key' ), next );
	} );

	// Fly to cart (1.0.0). With auto-open off, the added product's image
	// flies into the floating cart, which then pulses (the design's
	// playFly() and afterAdd()). It only follows WooCommerce's own add
	// events: nothing here touches the add itself.
	var ADD_BUTTONS = '.add_to_cart_button, .single_add_to_cart_button, .wc-block-components-product-button__button';
	// The product page's gallery: WooCommerce's, the gallery blocks', or what
	// a gallery plugin prints inside the Product Image Gallery block.
	var GALLERIES = '.woocommerce-product-gallery, .wp-block-woocommerce-product-image-gallery, .wp-block-woocommerce-product-gallery, .wc-block-product-gallery-large-image, .wp-block-woocommerce-product-image';
	// The add-to-cart button pressed last, and an add waiting for its second
	// event (onAdded()).
	var pressedAdd = null;
	var pendingAdd = null;

	if ( cfg.fly ) {
		// The Blocks event names no product, and Safari doesn't focus a
		// clicked button, so remember which add-to-cart button was pressed.
		// This only reads the click: it never prevents or stops it.
		document.addEventListener(
			'click',
			function ( event ) {
				var button = event.target.closest && event.target.closest( ADD_BUTTONS );
				if ( button ) {
					pressedAdd = { el: button, at: Date.now() };
				}
			},
			true
		);
	}

	/**
	 * The largest image showing in an element: the product photo, not a
	 * gallery's thumbnails, a brand logo or a swatch. Not WooCommerce's hover
	 * zoom either (`.zoomImg`): the full-size image it lays over the photo,
	 * transparent until hovered.
	 *
	 * @param {Element} scope The element.
	 * @return {?Element} The image.
	 */
	function largestImage( scope ) {
		var best = null;
		var bestArea = 0;
		scope.querySelectorAll( 'img:not(.zoomImg)' ).forEach( function ( img ) {
			var box = img.getBoundingClientRect();
			if ( box.width * box.height > bestArea && onScreen( box ) ) {
				var style = window.getComputedStyle( img );
				if ( 'hidden' !== style.visibility && parseFloat( style.opacity ) > 0 ) {
					best = img;
					bestArea = box.width * box.height;
				}
			}
		} );
		return best;
	}

	/**
	 * The product image next to an add-to-cart button: in its shop loop or
	 * Product Collection item, or on the product page; else in the nearest
	 * ancestor that has an image, as in a quick view.
	 *
	 * @param {Element} button The button.
	 * @return {?Element} The image.
	 */
	function productImage( button ) {
		var scope = button.closest( 'li.product, .wc-block-product, .product' );
		for ( var el = button.parentElement, depth = 0; ! scope && el && depth < 6; el = el.parentElement, depth++ ) {
			if ( el.querySelector( 'img' ) ) {
				scope = el;
			}
		}
		return scope ? largestImage( scope ) : null;
	}

	/**
	 * The image an add came from: by the button the jQuery event names, the
	 * add-to-cart button pressed last, or the focused one.
	 *
	 * @param {*} [button] The event's button (a jQuery object), if any.
	 * @return {?Element} The image.
	 */
	function addSource( button ) {
		var el = button && button.jquery ? button[ 0 ] : null;
		if ( ! el && pressedAdd && Date.now() - pressedAdd.at < 15000 ) {
			el = pressedAdd.el;
		}
		if ( ! el && document.activeElement && document.activeElement.closest ) {
			el = document.activeElement.closest( ADD_BUTTONS );
		}
		pressedAdd = null;
		return el && el.isConnected ? productImage( el ) : null;
	}

	/**
	 * @param {DOMRect} box A box.
	 * @return {boolean} Whether any of it is on screen.
	 */
	function onScreen( box ) {
		return box.width > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
	}

	/**
	 * The floating cart, if it's on screen: not hidden on this page or
	 * device, nor behind the open drawer.
	 *
	 * @return {?Element} The floating cart.
	 */
	function visibleBubble() {
		var bubble = document.getElementById( 'shaped-cart-bubble' );
		return bubble && bubble.getClientRects().length && onScreen( bubble.getBoundingClientRect() ) ? bubble : null;
	}

	/**
	 * Fly an image into the floating cart: a 64px copy moves on three nested
	 * layers (X, Y and the image), with the design's timings, then the
	 * floating cart pulses. With reduced motion, or no image on screen, only
	 * the pulse plays; with the floating cart off screen, nothing does.
	 *
	 * @param {?Element} img The product image.
	 */
	function flyToCart( img ) {
		var bubble = visibleBubble();
		if ( ! bubble ) {
			return;
		}
		var from = img && img.getClientRects().length ? img.getBoundingClientRect() : null;
		var reduce = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		if ( reduce || ! from || ! onScreen( from ) || ! bubble.animate ) {
			pulse( bubble );
			return;
		}

		var size = 64;
		var to = bubble.getBoundingClientRect();
		var left = from.left + from.width / 2 - size / 2;
		var top = from.top + from.height / 2 - size / 2;
		var dx = to.left + to.width / 2 - ( left + size / 2 );
		var dy = to.top + to.height / 2 - ( top + size / 2 );
		var duration = cfg.flyDuration || 550;
		var lift = Math.min( 56, size * 0.28 );

		var x = document.createElement( 'div' );
		var y = document.createElement( 'div' );
		var copy = document.createElement( 'img' );
		x.className = 'shaped-cart-fly';
		x.setAttribute( 'aria-hidden', 'true' );
		x.style.left = left + 'px';
		x.style.top = top + 'px';
		y.className = 'shaped-cart-fly__y';
		copy.className = 'shaped-cart-fly__img';
		copy.alt = '';
		copy.src = img.currentSrc || img.src;
		y.appendChild( copy );
		x.appendChild( y );
		document.body.appendChild( x );

		flying++;
		x.animate( [ { transform: 'translateX(0)' }, { transform: 'translateX(' + dx + 'px)' } ], { duration: duration, easing: 'cubic-bezier(.37,0,.63,1)', fill: 'forwards' } );
		y.animate(
			[
				{ transform: 'translateY(0)', easing: 'cubic-bezier(.61,1,.88,1)' },
				{ transform: 'translateY(' + -lift + 'px)', offset: 0.3, easing: 'cubic-bezier(.12,0,.39,0)' },
				{ transform: 'translateY(' + dy + 'px)' },
			],
			{ duration: duration, fill: 'forwards' }
		);
		var flight = copy.animate(
			[
				{ transform: 'scale(1)', opacity: 1, borderRadius: '10px' },
				{ transform: 'scale(.15)', opacity: 0.7, borderRadius: '50%' },
			],
			{ duration: duration, easing: 'cubic-bezier(.37,0,.63,1)', fill: 'forwards' }
		);
		flight.onfinish = flight.oncancel = function () {
			x.remove();
			pulse( bubble );
			flyDone();
		};
	}

	/**
	 * Pulse the floating cart (scale 1 → 1.16 → 1, the design's afterAdd()).
	 *
	 * @param {Element} bubble The floating cart.
	 */
	function pulse( bubble ) {
		flying++;
		var played = bubble.animate
			? bubble.animate( [ { transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.4 }, { transform: 'scale(1)' } ], { duration: 360, easing: 'cubic-bezier(.65,0,.35,1)' } )
			: null;
		if ( played ) {
			played.onfinish = played.oncancel = flyDone;
		} else {
			flyDone();
		}
	}

	/**
	 * A flight or pulse ended: after the last one, the floating cart shows
	 * the cart it waited with.
	 */
	function flyDone() {
		flying = Math.max( 0, flying - 1 );
		if ( ! flying && heldCart ) {
			var cart = heldCart;
			heldCart = null;
			paintValues( cart, true );
		}
		showAddedTip();
	}

	/**
	 * Show the free shipping tooltip for 3s after an add: once tipDue is set
	 * (the new amount is painted) and no flight or pulse is playing.
	 */
	function showAddedTip() {
		if ( ! tipDue || flying ) {
			return;
		}
		tipDue = false;
		var bubble = document.getElementById( 'shaped-cart-bubble' );
		if ( ! bubble || ! bubble.querySelector( '[data-shaped-cart-tip]' ) ) {
			return;
		}
		bubble.classList.remove( 'is-tip-off' );
		bubble.classList.add( 'is-tip' );
		clearTimeout( tipTimer );
		tipTimer = setTimeout( function () {
			bubble.classList.remove( 'is-tip' );
		}, 3000 );
	}

	/**
	 * An add to cart, from either event: refresh the drawer, then open it
	 * (auto-open) or play Fly to cart. WooCommerce's block scripts re-fire
	 * jQuery's added_to_cart as wc-blocks_added_to_cart in the same task,
	 * so one add can bring both: they run once, with the button the jQuery
	 * event names.
	 *
	 * @param {*} [button] The add-to-cart button, when the event names it.
	 */
	function onAdded( button ) {
		if ( pendingAdd ) {
			pendingAdd.button = pendingAdd.button || button;
			return;
		}
		pendingAdd = { button: button };
		setTimeout( function () {
			var add = pendingAdd;
			pendingAdd = null;
			if ( cfg.fly ) {
				flyToCart( addSource( add.button ) );
			}
			refresh().then( function () {
				if ( cfg.autoOpen ) {
					open();
				} else {
					tipDue = true;
					showAddedTip();
				}
			} );
		}, 0 );
	}

	// Esc hides the free shipping tooltip, and keeps it hidden until the
	// pointer or focus leaves the floating cart if it was there.
	var tipBubble = document.getElementById( 'shaped-cart-bubble' );
	if ( tipBubble && tipBubble.querySelector( '[data-shaped-cart-tip]' ) ) {
		document.addEventListener( 'keydown', function ( event ) {
			if ( 'Escape' === event.key && tipBubble.querySelector( '[data-shaped-cart-tip]' ).getClientRects().length ) {
				tipBubble.classList.remove( 'is-tip' );
				if ( tipBubble.matches( ':hover' ) || tipBubble.contains( tipBubble.ownerDocument.activeElement ) ) {
					tipBubble.classList.add( 'is-tip-off' );
				}
			}
		} );
		[ 'mouseleave', 'focusout' ].forEach( function ( type ) {
			tipBubble.addEventListener( type, function () {
				tipBubble.classList.remove( 'is-tip-off' );
			} );
		} );
	}

	// WooCommerce's classic AJAX add-to-cart fires this jQuery event on
	// document.body; jQuery is a hard dependency of WooCommerce's own
	// add-to-cart script, so it is present whenever that flow runs. Covers
	// archive/shop-loop buttons and any quick-view plugin built on the same
	// classic AJAX script. Its fourth argument is the button.
	if ( window.jQuery ) {
		window.jQuery( document.body ).on( 'added_to_cart', function ( event, fragments, hash, button ) {
			onAdded( button );
		} );
	}

	// WooCommerce Blocks (Product Collection block buttons, block-based
	// quick views, the mini-cart block) dispatch this as a real DOM
	// CustomEvent on document.body instead of a jQuery event.
	document.body.addEventListener( 'wc-blocks_added_to_cart', function () {
		onAdded();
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

	/**
	 * Whether a gallery's photo shows yet: an image is on top in the middle
	 * of its visible part (not a gallery's loading veil), and no layer of the
	 * gallery is still fading in.
	 *
	 * @param {Element} img     The photo.
	 * @param {Element} gallery Its gallery.
	 * @return {boolean} Whether it shows.
	 */
	function galleryShows( img, gallery ) {
		var box = img.getBoundingClientRect();
		var top = document.elementFromPoint(
			( Math.max( box.left, 0 ) + Math.min( box.right, window.innerWidth ) ) / 2,
			( Math.max( box.top, 0 ) + Math.min( box.bottom, window.innerHeight ) ) / 2
		);
		if ( ! top || 'IMG' !== top.tagName ) {
			return false;
		}
		for ( var el = img; el && el !== gallery.parentElement; el = el.parentElement ) {
			if ( parseFloat( window.getComputedStyle( el ).opacity ) < 1 ) {
				return false;
			}
		}
		return true;
	}

	// The same form with auto-open off: fly from the product's gallery once
	// the page has loaded and the photo shows, or after 2.5s anyway (only
	// the pulse, if it has no photo by then). Drawer_Renderer prints
	// just-added for it. The free shipping tooltip follows the flight.
	if ( cfg.fly && root.hasAttribute( 'data-shaped-cart-just-added' ) ) {
		var galleryChecks = 0;
		var flyFromGallery = function () {
			// A gallery plugin's own markup (WooGallery on a classic theme)
			// matches no GALLERIES: then the product's largest image.
			var addButton = document.querySelector( '.single_add_to_cart_button' );
			var gallery = document.querySelector( GALLERIES ) || ( addButton && addButton.closest( '.product' ) );
			var img = gallery ? largestImage( gallery ) : null;
			if ( gallery && ! ( img && galleryShows( img, gallery ) ) && ++galleryChecks < 25 ) {
				setTimeout( flyFromGallery, 100 );
				return;
			}
			flyToCart( img );
			tipDue = true;
			showAddedTip();
		};
		if ( 'complete' === document.readyState ) {
			flyFromGallery();
		} else {
			window.addEventListener( 'load', flyFromGallery );
		}
	} else if ( root.hasAttribute( 'data-shaped-cart-just-added' ) ) {
		tipDue = true;
		showAddedTip();
	}

	syncWithServerCart();

	window.addEventListener( 'pageshow', function ( event ) {
		if ( event.persisted ) {
			syncWithServerCart( true );
		}
	} );
} )();
