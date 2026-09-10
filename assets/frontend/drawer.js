/**
 * RenoCart storefront runtime — vanilla JS, no framework, no bundler.
 *
 * Talks to the WooCommerce Store API directly for every cart-changing
 * action, re-renders the drawer from the response, and manages the drawer's
 * dialog accessibility (focus trap, Esc, focus return).
 */
( function () {
	'use strict';

	var cfg = window.renoCartFrontend || {};
	var root = document.getElementById( 'reno-cart' );
	if ( ! root ) {
		return;
	}

	var itemsWrap = root.querySelector( '.reno-cart__body--items' );
	var emptyWrap = root.querySelector( '.reno-cart__body--empty' );
	var footerWrap = root.querySelector( '.reno-cart__footer' );
	var liveRegion = root.querySelector( '.reno-cart__live' );
	var lastFocused = null;
	var currentNonce = cfg.nonce || '';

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
		var url = ( cfg.storeApiRoot || '/wp-json/wc/store/v1/' ) + path;
		var opts = {
			method: body ? 'POST' : 'GET',
			credentials: 'same-origin',
			headers: {
				'Content-Type': 'application/json',
				Nonce: currentNonce,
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
		var minorUnit = totals.currency_minor_unit || 2;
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
	 * Escape text for safe insertion into innerHTML.
	 *
	 * @param {string} text Raw text.
	 * @return {string}
	 */
	function escapeHtml( text ) {
		var div = document.createElement( 'div' );
		div.textContent = String( text == null ? '' : text );
		return div.innerHTML;
	}

	/**
	 * Decode HTML entities in a Store API error message (WooCommerce
	 * pre-escapes these for HTML insertion, e.g. `&quot;ads&quot;`) back to
	 * plain text for safe `.textContent` display. The element is never
	 * attached to the document, so nothing it parses ever executes.
	 *
	 * @param {string} text Entity-encoded text.
	 * @return {string}
	 */
	function decodeEntities( text ) {
		var div = document.createElement( 'div' );
		div.innerHTML = String( text == null ? '' : text );
		return div.textContent || '';
	}

	/**
	 * Rebuild the drawer's item list, subtotal, coupons, and every trigger's
	 * count badge from a Store API cart response.
	 *
	 * @param {Object} cart Store API `/cart` response.
	 */
	function renderCart( cart ) {
		var count = cart.items_count || 0;

		document.querySelectorAll( '[data-reno-cart-count]' ).forEach( function ( el ) {
			el.textContent = String( count );
		} );

		var subtotalEls = document.querySelectorAll(
			'[data-reno-cart-subtotal], [data-reno-cart-total]'
		);
		subtotalEls.forEach( function ( el ) {
			el.innerHTML = wcPriceHtml( cart.totals.total_items, cart.totals );
		} );

		document.querySelectorAll( '[data-reno-cart-grand-total], [data-reno-cart-checkout-total]' ).forEach( function ( el ) {
			el.innerHTML = wcPriceHtml( cart.totals.total_price, cart.totals );
		} );

		// The Total row's crossed-out "regular" total, shown only while a
		// discount is applied — mirrors a single item's regular/current
		// price pair. The element doesn't exist in the DOM at all unless a
		// discount was already applied at server-render time, so it has to
		// be created/removed here, not just updated in place (same pattern
		// as the discount rows below).
		var totalPriceWrap = root.querySelector( '.reno-cart__row--total .reno-cart__row-price' );
		if ( totalPriceWrap ) {
			var totalDiscount = ( parseInt( cart.totals.total_discount, 10 ) || 0 ) + ( parseInt( cart.totals.total_discount_tax, 10 ) || 0 );
			var totalRegularEl = totalPriceWrap.querySelector( '[data-reno-cart-total-regular]' );
			if ( 'regularSale' === cfg.totalStyle && totalDiscount > 0 ) {
				if ( ! totalRegularEl ) {
					totalRegularEl = document.createElement( 'span' );
					totalRegularEl.className = 'reno-cart__item-price-regular';
					totalRegularEl.setAttribute( 'data-reno-cart-total-regular', '' );
					totalPriceWrap.insertBefore( totalRegularEl, totalPriceWrap.firstChild );
				}
				totalRegularEl.innerHTML = wcPriceHtml( ( parseInt( cart.totals.total_price, 10 ) || 0 ) + totalDiscount, cart.totals );
			} else if ( totalRegularEl ) {
				totalRegularEl.remove();
			}
		}

		document.querySelectorAll( '.reno-cart-bubble' ).forEach( function ( bubble ) {
			if ( bubble.dataset.hideEmpty === '1' ) {
				bubble.style.display = count === 0 ? 'none' : '';
			}
		} );

		if ( ! itemsWrap ) {
			return;
		}

		if ( 0 === cart.items.length ) {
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

		var html = '<ul class="reno-cart__items">';
		cart.items.forEach( function ( item ) {
			html += renderItem( item );
		} );
		html += '</ul>';
		itemsWrap.innerHTML = html;

		var couponsWrap = root.querySelector( '.reno-cart__footer' );
		if ( couponsWrap ) {
			couponsWrap
				.querySelectorAll( '.reno-cart__row--discount' )
				.forEach( function ( el ) {
					el.remove();
				} );
			( cart.coupons || [] ).forEach( function ( coupon ) {
				var row = document.createElement( 'div' );
				row.className = 'reno-cart__row reno-cart__row--discount';
				row.innerHTML =
					'<div class="reno-cart__coupon-chip-wrap">' +
					'<span class="reno-cart__coupon-static-label">Coupon</span>' +
					'<span class="reno-cart__coupon-chip">' +
					'<span>' + escapeHtml( decodeEntities( coupon.code ) ) + '</span>' +
					'<button type="button" class="reno-cart__coupon-remove" data-reno-cart-remove-coupon="' +
					escapeHtml( decodeEntities( coupon.code ) ) +
					'" aria-label="Remove coupon">&times;</button>' +
					'</span>' +
					'</div>' +
					'<span class="reno-cart__discount-amount">&minus; ' + wcPriceHtml( coupon.totals.total_discount, cart.totals ) + '</span>';
				var subtotalRow = couponsWrap.querySelector( '.reno-cart__row--subtotal' );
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
			var shippingRow = couponsWrap.querySelector( '.reno-cart__row--shipping' );
			var hasShippingRate = ( cart.shipping_rates || [] ).some( function ( pkg ) {
				return pkg.shipping_rates && pkg.shipping_rates.length;
			} );
			if ( cfg.showShipping && cart.needs_shipping && hasShippingRate ) {
				if ( ! shippingRow ) {
					shippingRow = document.createElement( 'div' );
					shippingRow.className = 'reno-cart__row reno-cart__row--shipping';
					shippingRow.innerHTML = '<span>' + escapeHtml( cfg.shippingLabel ) + '</span><span data-reno-cart-shipping></span>';
					var lastDiscountRow = couponsWrap.querySelectorAll( '.reno-cart__row--discount' );
					var shippingAnchor = lastDiscountRow.length
						? lastDiscountRow[ lastDiscountRow.length - 1 ]
						: couponsWrap.querySelector( '.reno-cart__row--subtotal' );
					if ( shippingAnchor ) {
						shippingAnchor.insertAdjacentElement( 'afterend', shippingRow );
					} else {
						couponsWrap.insertBefore( shippingRow, couponsWrap.firstChild );
					}
				}
				var shippingTotal = ( parseInt( cart.totals.total_shipping, 10 ) || 0 ) + ( parseInt( cart.totals.total_shipping_tax, 10 ) || 0 );
				shippingRow.querySelector( '[data-reno-cart-shipping]' ).innerHTML =
					shippingTotal > 0 ? wcPriceHtml( shippingTotal, cart.totals ) : escapeHtml( cfg.i18n.shippingFree );
			} else if ( shippingRow ) {
				shippingRow.remove();
			}
		}

		announce( count );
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
			regularPrice = '<span class="reno-cart__item-price-regular">' + wcPriceHtml( lineRegular, item.prices ) + '</span>';
		}

		var savings = '';
		if ( cfg.prodSavings && onSale ) {
			var percentage = Math.round( ( ( unitRegular - unitSale ) / unitRegular ) * 100 ) + '%';
			var amount = money( ( unitRegular - unitSale ) * qty, item.prices );
			var text = String( cfg.savingsText || '' )
				.replace( '{saving_percentage}', percentage )
				.replace( '{saving_amount}', amount );
			savings = '<span class="reno-cart__item-savings">' + escapeHtml( text ) + '</span>';
		}

		var image =
			item.images && item.images[ 0 ]
				? '<img src="' + escapeHtml( item.images[ 0 ].thumbnail ) + '" alt="" width="64" height="64">'
				: '';

		var variation = '';
		if ( item.variation && item.variation.length ) {
			variation = '<div class="reno-cart__item-meta">';
			item.variation.forEach( function ( v ) {
				variation +=
					'<span>' + escapeHtml( decodeEntities( v.attribute ) ) + ': ' + escapeHtml( decodeEntities( v.value ) ) + '</span>';
			} );
			variation += '</div>';
		}

		return (
			'<li class="reno-cart__item" data-reno-cart-key="' + escapeHtml( item.key ) + '">' +
			'<div class="reno-cart__item-media">' +
			image +
			'<button type="button" class="reno-cart__item-remove" data-reno-cart-remove aria-label="Remove item">' +
			'<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"></path></svg>' +
			'</button>' +
			'</div>' +
			'<div class="reno-cart__item-body">' +
			'<a class="reno-cart__item-title" href="' + escapeHtml( item.permalink ) + '">' +
			escapeHtml( decodeEntities( item.name ) ) +
			'</a>' +
			variation +
			'<div class="reno-cart__item-controls">' +
			'<div class="reno-cart__qty" role="group" aria-label="Quantity">' +
			'<button type="button" class="reno-cart__qty-btn" data-reno-cart-qty-decrease aria-label="Decrease quantity"' + ( item.quantity <= 1 ? ' disabled' : '' ) + '>&minus;</button>' +
			'<input type="number" inputmode="numeric" min="1" class="reno-cart__qty-input" value="' + escapeHtml( item.quantity ) + '" aria-label="Quantity">' +
			'<button type="button" class="reno-cart__qty-btn" data-reno-cart-qty-increase aria-label="Increase quantity">+</button>' +
			'</div>' +
			'</div>' +
			'</div>' +
			'<div class="reno-cart__item-price">' +
			'<div class="reno-cart__item-price-row">' +
			regularPrice +
			'<span class="reno-cart__item-price-current">' +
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
			liveRegion.textContent = count + ' item' + ( 1 === count ? '' : 's' ) + ' in cart.';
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
	/* Open / close + focus management                                   */
	/* ---------------------------------------------------------------- */

	/**
	 * Open the drawer as a modal dialog.
	 */
	function open() {
		lastFocused = document.activeElement;
		root.classList.add( 'is-open' );
		root.setAttribute( 'aria-hidden', 'false' );
		document.body.classList.add( 'reno-cart-locked' );
		document.addEventListener( 'keydown', onKeydown );

		var closeBtn = root.querySelector( '.reno-cart__close' );
		if ( closeBtn ) {
			closeBtn.focus();
		}
	}

	/**
	 * Close the drawer and return focus to whatever opened it.
	 */
	function close() {
		root.classList.remove( 'is-open' );
		root.setAttribute( 'aria-hidden', 'true' );
		document.body.classList.remove( 'reno-cart-locked' );
		document.removeEventListener( 'keydown', onKeydown );

		if ( lastFocused && typeof lastFocused.focus === 'function' ) {
			lastFocused.focus();
		}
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
		var errorEl = root.querySelector( '[data-reno-cart-coupon-error]' );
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
	 * @param {Element} couponToggle The `[data-reno-cart-coupon-toggle]` element.
	 */
	function toggleCoupon( couponToggle ) {
		var wrap = couponToggle.closest( '.reno-cart__coupon' );
		var expanded = wrap.classList.toggle( 'is-expanded' );
		couponToggle.setAttribute( 'aria-expanded', expanded ? 'true' : 'false' );
	}

	/* ---------------------------------------------------------------- */
	/* Event wiring                                                      */
	/* ---------------------------------------------------------------- */

	document.addEventListener( 'click', function ( event ) {
		var openTrigger = event.target.closest( '[data-reno-cart-open]' );
		if ( openTrigger ) {
			event.preventDefault();
			open();
			return;
		}

		if ( event.target.closest( '[data-reno-cart-close]' ) ) {
			event.preventDefault();
			close();
			return;
		}

		var qtyBtn = event.target.closest( '[data-reno-cart-qty-decrease], [data-reno-cart-qty-increase]' );
		if ( qtyBtn ) {
			if ( qtyBtn.disabled ) {
				return;
			}
			var item = qtyBtn.closest( '.reno-cart__item' );
			var input = item.querySelector( '.reno-cart__qty-input' );
			var next = Math.max(
				1,
				parseInt( input.value, 10 ) + ( qtyBtn.hasAttribute( 'data-reno-cart-qty-increase' ) ? 1 : -1 )
			);
			input.value = next;
			var decreaseBtn = item.querySelector( '[data-reno-cart-qty-decrease]' );
			if ( decreaseBtn ) {
				decreaseBtn.disabled = next <= 1;
			}
			updateItem( item.getAttribute( 'data-reno-cart-key' ), next );
			return;
		}

		if ( event.target.closest( '[data-reno-cart-remove]' ) ) {
			var removeItemEl = event.target.closest( '.reno-cart__item' );
			removeItem( removeItemEl.getAttribute( 'data-reno-cart-key' ) );
			return;
		}

		var couponToggle = event.target.closest( '[data-reno-cart-coupon-toggle]' );
		if ( couponToggle ) {
			toggleCoupon( couponToggle );
			return;
		}

		if ( event.target.closest( '[data-reno-cart-apply-coupon]' ) ) {
			var couponWrap = event.target.closest( '.reno-cart__coupon' );
			var codeInput = couponWrap.querySelector( '.reno-cart__coupon-input' );
			if ( codeInput.value.trim() ) {
				applyCoupon( codeInput.value.trim() );
			}
			return;
		}

		var removeCouponBtn = event.target.closest( '[data-reno-cart-remove-coupon]' );
		if ( removeCouponBtn ) {
			removeCoupon( removeCouponBtn.getAttribute( 'data-reno-cart-remove-coupon' ) );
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

		var couponToggle = event.target.closest( '[data-reno-cart-coupon-toggle]' );
		if ( couponToggle ) {
			event.preventDefault();
			toggleCoupon( couponToggle );
			return;
		}

		var openTrigger = event.target.closest( '[data-reno-cart-open][role="button"]' );
		if ( openTrigger ) {
			event.preventDefault();
			open();
			return;
		}

		var closeTrigger = event.target.closest( '[data-reno-cart-close][role="button"]' );
		if ( closeTrigger ) {
			event.preventDefault();
			close();
		}
	} );

	document.addEventListener( 'change', function ( event ) {
		if ( ! event.target.classList.contains( 'reno-cart__qty-input' ) ) {
			return;
		}
		var item = event.target.closest( '.reno-cart__item' );
		var next = Math.max( 1, parseInt( event.target.value, 10 ) || 1 );
		event.target.value = next;
		var decreaseBtn = item.querySelector( '[data-reno-cart-qty-decrease]' );
		if ( decreaseBtn ) {
			decreaseBtn.disabled = next <= 1;
		}
		updateItem( item.getAttribute( 'data-reno-cart-key' ), next );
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
	if ( root.hasAttribute( 'data-reno-cart-auto-open' ) ) {
		open();
	}
} )();
