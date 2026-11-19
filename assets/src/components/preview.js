/**
 * Live preview pane — a representation of the drawer/triggers rendered from
 * the current (unsaved) settings, matching the source design's preview
 * panel. Sample data only; the real storefront renders from the real cart.
 */
import { useState, useEffect } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { parseDimension, formatDimension } from '../utils';

const SAMPLE_ITEMS = [
	{
		id: 'beanie',
		name: 'Merino Wool Beanie',
		variation: 'Color: Charcoal / Size: M',
		itemData: [
			{ key: 'Recipient name', value: 'Jacob' },
			{ key: 'Gift message', value: 'Happy birthday Jacob! Stay warm on those winter hikes.' },
		],
		unit: 24,
		reg: 28,
		pct: '15%',
		stock: null,
		disc: true,
		initQty: 2,
	},
	{ id: 'socks', name: 'Trail Running Socks', variation: '', itemData: [ { key: 'Name', value: 'Emily' } ], unit: 30, reg: 0, pct: '', stock: 3, disc: false, initQty: 1 },
];
const SAMPLE_SHIPPING = 12;
// Sample goal, not the store's: the preview's prices are sample dollars,
// whatever the store currency. With the sample items it leaves $12.00 to go.
const SAMPLE_FREE_SHIPPING_GOAL = 90;

function money( n ) {
	return '$' + n.toFixed( 2 );
}

function Icon( { icons, iconKey, className, style } ) {
	const icon = ( icons || [] ).find( ( i ) => i.value === iconKey );
	if ( ! icon ) {
		return null;
	}
	// eslint-disable-next-line react/no-danger -- server-supplied SVG from the plugin's own icon registry.
	return <span className={ className } style={ style } dangerouslySetInnerHTML={ { __html: icon.svg } } />;
}

// Settings_Repository::INLINE_TAG_PATTERN: the emphasis tags a free shipping
// label may use. Everything else in a label is text.
const INLINE_TAG_RE = /(<\/?(?:strong|b|em|i)\b[^>]*>)/i;

/**
 * A free shipping label as HTML, the way the storefront will show it once
 * saved: Settings_Repository::sanitize_inline_html() (other tags removed)
 * followed by inline_html_markup() (emphasis tags bare, all other text
 * escaped, a typed entity like "&amp;" not escaped twice). The label is the
 * unsaved field value, so the sanitizing step is mirrored here too.
 *
 * @param {string} text   Label setting.
 * @param {string} amount Formatted remaining amount for {remaining_amount}.
 * @return {string}
 */
function inlineLabelHtml( text, amount ) {
	return String( text || '' )
		.replace( /<(script|style)[^>]*?>[\s\S]*?<\/\1>/gi, '' )
		.split( INLINE_TAG_RE )
		.map( ( part, i ) => {
			if ( i % 2 ) {
				const tag = /^<(\/?)([a-z]+)/i.exec( part );
				return '<' + tag[ 1 ] + tag[ 2 ].toLowerCase() + '>';
			}
			// Decode in an inert <template>, "<" protected so nothing parses
			// as a tag, then escape: the text shows exactly as typed.
			const tpl = document.createElement( 'template' );
			tpl.innerHTML = part.replace( /<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, '' ).replace( /</g, '&lt;' );
			return tpl.content.textContent.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );
		} )
		.join( '' )
		.split( '{remaining_amount}' )
		.join( amount );
}

function FreeShippingBar( { s, total, forceReached } ) {
	const remaining = Math.max( 0, SAMPLE_FREE_SHIPPING_GOAL - total );
	const reached = forceReached || remaining <= 0;
	const pct = reached ? 100 : Math.max( 0, Math.min( 100, ( total / SAMPLE_FREE_SHIPPING_GOAL ) * 100 ) );
	const isHeader = 'header' === s.freeShippingPlacement;
	// Same as the server's int sanitizer (absint, then 2–24), so a cleared or
	// 0 field previews the 2px bar that saving will store — not 8px.
	const height = Math.max( 2, Math.min( 24, Math.abs( parseInt( s.freeShippingHeight, 10 ) || 0 ) ) ) + 'px';

	return (
		<div
			className={ 'shaped-cart-pv-fsb' + ( isHeader ? ' is-header' : '' ) + ( reached ? ' is-reached' : '' ) }
			style={ {
				...( isHeader ? { borderBottom: '1px solid ' + s.cartBorder } : {} ),
				// The reached tint, check and text shade are all mixed from the
				// fill color in style.css — mirrors .shaped-cart__fsb.is-reached.
				'--shaped-cart-pv-fsb-fill': s.freeShippingFill,
			} }
		>
			<div className="shaped-cart-pv-fsb-label">
				{ reached && (
					<span className="shaped-cart-pv-fsb-icon" aria-hidden="true">
						<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
					</span>
				) }
				<div
					className="shaped-cart-pv-fsb-text"
					// eslint-disable-next-line react/no-danger -- escaped by inlineLabelHtml(), which keeps only attribute-free emphasis tags.
					dangerouslySetInnerHTML={ { __html: inlineLabelHtml( reached ? s.freeShippingReachedText : s.freeShippingText, money( remaining ) ) } }
				/>
			</div>
			<div className="shaped-cart-pv-fsb-track" style={ { height, background: s.freeShippingTrack } }>
				<span className="shaped-cart-pv-fsb-fill" style={ { width: pct + '%', backgroundColor: s.freeShippingFill } } />
			</div>
		</div>
	);
}

function DrawerPreview( { values: s, icons, pvState, isModal } ) {
	const [ qty, setQty ] = useState( {} );
	const [ removed, setRemoved ] = useState( [] );
	const [ couponOpen, setCouponOpen ] = useState( null );
	const [ couponDraft, setCouponDraft ] = useState( '' );
	const [ couponApplied, setCouponApplied ] = useState( '' );

	const empty = 'empty' === pvState;
	const items = SAMPLE_ITEMS.filter( ( it ) => ! removed.includes( it.id ) );
	const qtyOf = ( it ) => Math.max( 1, Number( qty[ it.id ] ) || it.initQty );
	const bump = ( it, d ) =>
		setQty( ( m ) => ( { ...m, [ it.id ]: Math.max( 1, Math.min( 99, qtyOf( it ) + d ) ) } ) );

	const count = items.reduce( ( n, it ) => n + qtyOf( it ), 0 );
	const total = items.reduce( ( n, it ) => n + it.unit * qtyOf( it ), 0 );
	const isOpen = null === couponOpen ? 'expanded' === s.couponState : couponOpen;
	const discount = couponApplied ? Math.min( 20, total ) : 0;
	const grandTotal = Math.max( 0, total - discount + ( s.showShipping ? SAMPLE_SHIPPING : 0 ) );

	const parsedRadius = parseDimension( s.cartBtnRadius, 'px' );
	const radius = formatDimension( parsedRadius.value, parsedRadius.unit );
	const radius2 = formatDimension( Math.max( 0, parsedRadius.value - 2 ), parsedRadius.unit );

	const frameStyle = {
		background: s.cartBg,
		color: s.cartTextColor,
		boxShadow: '0 6px 20px rgba(0,0,0,.13)',
		// Side-right/side-left fill the full height of the preview stage,
		// flush against its edge (square corners, like a real edge-anchored
		// drawer); centre modal is a real modal instead — inset, rounded,
		// and capped short of full height, matching the storefront's own
		// max-height:85vh treatment.
		...( isModal ? { height: 'auto', maxHeight: '85%', borderRadius: '10px' } : { borderRadius: 0 } ),
	};

	const isEmpty = empty || 0 === items.length;
	const fsbOn = !! s.freeShippingEnable && ! isEmpty;
	// "Goal reached" preview state: the same sample cart, with the bar shown
	// as reached whatever the sample total.
	const fsbReached = 'reached' === pvState;
	// Measured like WooCommerce's Free shipping method: after the discount.
	const fsbTotal = Math.max( 0, total - discount );

	return (
		<div className="shaped-cart-pv-frame" style={ frameStyle }>
			<div className="shaped-cart-pv-head" style={ { borderBottom: '1px solid ' + s.cartBorder } }>
				<span className="shaped-cart-pv-heading">
					{ !! s.hdrShowIcon && <Icon icons={ icons } iconKey={ s.hdrIconKey } className="shaped-cart-pv-heading-icon" /> }
					{ s.hdrTitle }{ s.hdrShowCount ? ' (' + ( isEmpty ? 0 : count ) + ')' : '' }
				</span>
				<button type="button" aria-label="Close cart" className="shaped-cart-pv-close">×</button>
			</div>

			{ fsbOn && 'header' === s.freeShippingPlacement && <FreeShippingBar s={ s } total={ fsbTotal } forceReached={ fsbReached } /> }

			{ isEmpty ? (
				<div className="shaped-cart-pv-empty">
					<span className="shaped-cart-pv-empty-icon" style={ { color: s.cartTextMuted } }>
						<Icon icons={ icons } iconKey={ s.hdrIconKey } />
					</span>
					<div className="shaped-cart-pv-empty-heading">{ s.emptyHeading }</div>
					<div className="shaped-cart-pv-empty-message" style={ { color: s.cartTextMuted } }>{ s.emptyMessage }</div>
					{ !! String( s.emptyButton || '' ).trim() && (
						<button
							type="button"
							className="shaped-cart-pv-empty-btn"
							style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor } }
						>
							{ s.emptyButton }
						</button>
					) }
				</div>
			) : (
				<>
					<div className="shaped-cart-pv-items">
						{ items.map( ( it, i ) => {
							const regularOn = !! s.showRegular && !! it.reg;
							const variationOn = !! s.prodShowVariation && !! it.variation;
							const saveOn = !! s.prodSavings && it.disc;
							const itemDataOn = !! s.prodShowItemData && it.itemData.length > 0;
							const stockOn = !! s.prodLowStock && null != it.stock && it.stock <= ( Number( s.stockThreshold ) || 0 );
							const saveText = String( s.savingsText || '' )
								.replace( '{saving_percentage}', it.pct )
								.replace( '{saving_amount}', money( it.reg - it.unit ) );
							const stockText = String( s.stockText || '' ).replace( '{qty}', String( it.stock ) );

							return (
								<div
									key={ it.id }
									className="shaped-cart-pv-item"
									style={ { borderBottom: i === items.length - 1 ? 'none' : '1px solid ' + s.cartBorder } }
								>
									<div className="shaped-cart-pv-item-thumb-wrap">
										<div className="shaped-cart-pv-item-thumb">
											<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
												<rect x="3" y="3" width="18" height="18" rx="2" />
												<circle cx="9" cy="9" r="1.75" />
												<path d="m21 15-5-5L5 21" />
											</svg>
										</div>
										<button
											type="button"
											className="shaped-cart-pv-item-remove"
											style={ { color: s.cartTextMuted } }
											aria-label="Remove item"
											onClick={ () => setRemoved( ( r ) => [ ...r, it.id ] ) }
										>
											<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
												<path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" />
											</svg>
										</button>
									</div>
									<div className="shaped-cart-pv-item-body">
										<div className="shaped-cart-pv-item-top">
											<span className="shaped-cart-pv-item-name">{ it.name }</span>
											<div className="shaped-cart-pv-item-price">
												{ regularOn && <span className="shaped-cart-pv-item-regular" style={ { color: s.regularColor } }>{ money( it.reg ) }</span> }
												<span className="shaped-cart-pv-item-current">{ money( it.unit ) }</span>
											</div>
										</div>
										{ ( variationOn || saveOn ) && (
											<div className="shaped-cart-pv-item-meta">
												{ variationOn && <span style={ { color: s.cartTextMuted } }>{ it.variation }</span> }
												{ saveOn && <span style={ { color: s.cartSaveColor } }>{ saveText }</span> }
											</div>
										) }
										{ itemDataOn && (
											<div className="shaped-cart-pv-item-data">
												{ it.itemData.map( ( d ) => (
													<div key={ d.key } className="shaped-cart-pv-item-data-row" style={ { color: s.cartTextMuted } }>
														<span style={ { color: s.cartTextColor } }>{ d.key }:</span> { d.value }
													</div>
												) ) }
											</div>
										) }
										{ stockOn && (
											<div className="shaped-cart-pv-item-stock">
												{ stockText }
											</div>
										) }
										{ false !== s.prodShowQty && (
											<div className="shaped-cart-pv-item-qty" style={ { borderColor: s.cartBorder, borderRadius: radius } }>
												<button type="button" style={ { color: s.cartTextMuted } } aria-label="Decrease quantity" onClick={ () => bump( it, -1 ) }>−</button>
												<span style={ { borderColor: s.cartBorder } }>{ qtyOf( it ) }</span>
												<button type="button" style={ { color: s.cartTextMuted } } aria-label="Increase quantity" onClick={ () => bump( it, 1 ) }>+</button>
											</div>
										) }
									</div>
								</div>
							);
						} ) }
					</div>

					<div className="shaped-cart-pv-footer" style={ { borderTop: '1px solid ' + s.cartBorder } }>
						{ !! s.couponEnable && (
							<div className="shaped-cart-pv-coupon" style={ { borderBottom: '1px solid ' + s.cartBorder } }>
								<div className="shaped-cart-pv-coupon-toggle" onClick={ () => setCouponOpen( ! isOpen ) }>
									<span>{ s.couponLabel }</span>
									<span className={ 'shaped-cart-pv-coupon-caret' + ( isOpen ? ' is-open' : '' ) }>
										<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
									</span>
								</div>
								{ isOpen && (
									<div className="shaped-cart-pv-coupon-form">
										<input
											value={ couponDraft }
											placeholder={ s.couponPlaceholder }
											onChange={ ( e ) => setCouponDraft( e.target.value ) }
											style={ {
												borderRadius: radius,
												borderColor: s.cartBorder,
												background: 'transparent',
												color: s.cartTextColor,
												// ::placeholder can't be styled inline — read by style.css.
												'--shaped-cart-pv-placeholder': s.cartTextMuted,
											} }
										/>
										<button
											type="button"
											style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor } }
											onClick={ () => {
												setCouponApplied( ( couponDraft || 'FREE20' ).trim().toUpperCase() );
												setCouponDraft( '' );
											} }
										>
											{ s.couponButton }
										</button>
									</div>
								) }
							</div>
						) }

						{ !! s.showSubtotal && (
							<div className="shaped-cart-pv-row is-strong">
								<span>{ s.subtotalLabel }</span>
								<span>{ money( total ) }</span>
							</div>
						) }

						{ !! couponApplied && (
							<div className="shaped-cart-pv-row">
								<div className="shaped-cart-pv-coupon-chip-wrap">
									<span className="shaped-cart-pv-coupon-static-label" style={ { color: s.cartTextColor } }>{ __( 'Coupon', 'reno-cart' ) }</span>
									<span className="shaped-cart-pv-coupon-chip">
										{ couponApplied }
										<button type="button" aria-label="Remove coupon" onClick={ () => setCouponApplied( '' ) }>
											<span className="dashicons dashicons-no-alt" />
										</button>
									</span>
								</div>
								<span className="shaped-cart-pv-discount">− { money( discount ) }</span>
							</div>
						) }

						{ !! s.showShipping && (
							<div className="shaped-cart-pv-row">
								<span>{ s.shippingLabel }</span>
								<span>{ money( SAMPLE_SHIPPING ) }</span>
							</div>
						) }

						{ fsbOn && 'subtotal' === s.freeShippingPlacement && <FreeShippingBar s={ s } total={ fsbTotal } forceReached={ fsbReached } /> }

						{ !! s.showTotal && (
							<div className="shaped-cart-pv-row is-strong">
								<span>{ s.totalLabel }</span>
								<span style={ { display: 'flex', alignItems: 'baseline', gap: 6 } }>
									{ 'regularSale' === s.totalStyle && discount > 0 && (
										<span className="shaped-cart-pv-item-regular" style={ { color: s.regularColor } }>{ money( total + ( s.showShipping ? SAMPLE_SHIPPING : 0 ) ) }</span>
									) }
									<span className="shaped-cart-pv-item-current">{ money( grandTotal ) }</span>
								</span>
							</div>
						) }

						<div className="shaped-cart-pv-note" style={ { color: s.cartTextMuted } }>{ s.sumNote }</div>

						<button
							type="button"
							className="shaped-cart-pv-checkout"
							style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor } }
						>
							{ s.checkoutLabel }{ s.checkoutTotal ? ' · ' + money( grandTotal ) : '' }
						</button>

						{ ( s.continueShopping || s.viewCartLink ) && (
							<div className="shaped-cart-pv-secondary">
								{ !! s.continueShopping && (
									<button type="button" style={ { borderColor: s.cartFieldBorder, background: s.cartBtn2Bg, color: s.cartTextColor, borderRadius: radius2 } }>
										{ s.continueLabel }
									</button>
								) }
								{ !! s.viewCartLink && (
									<button type="button" style={ { borderColor: s.cartFieldBorder, background: s.cartBtn2Bg, color: s.cartTextColor, borderRadius: radius2 } }>
										{ s.viewCartLabel }
									</button>
								) }
							</div>
						) }
					</div>
				</>
			) }
		</div>
	);
}

// Maps the "Position" setting to where the bubble sits inside its preview
// stage, so picking a corner is actually visible here rather than always
// rendering centered regardless of the setting.
const BUBBLE_POSITION_ALIGN = {
	br: { justifyContent: 'flex-end', alignItems: 'flex-end' },
	bl: { justifyContent: 'flex-start', alignItems: 'flex-end' },
	mr: { justifyContent: 'flex-end', alignItems: 'center' },
	ml: { justifyContent: 'flex-start', alignItems: 'center' },
};

function TriggersPreview( { values: s, icons } ) {
	const bubbleSize = parseDimension( s.bubbleSize, 'px' );
	const bubbleRadius = parseDimension( s.bubbleRadius, 'px' );
	const menuIconSize = parseDimension( s.menuIconSize, 'px' );
	const clampedBubbleSize = formatDimension( Math.max( 28, Math.min( 84, bubbleSize.value ) ), bubbleSize.unit );
	const bubbleAlign = BUBBLE_POSITION_ALIGN[ s.bubblePosition ] || BUBBLE_POSITION_ALIGN.br;

	return (
		<>
			<div className="shaped-cart-pv-trigger-box">
				<div className="shaped-cart-pv-trigger-label">{ __( 'Floating Cart', 'reno-cart' ) }</div>
				<div className="shaped-cart-pv-trigger-stage" style={ bubbleAlign }>
					{ s.bubbleEnable ? (
						<div
							className="shaped-cart-pv-bubble"
							style={ {
								height: clampedBubbleSize,
								width: s.bubbleShowTotal ? 'auto' : clampedBubbleSize,
								padding: s.bubbleShowTotal ? '0 16px' : '0',
								borderRadius: formatDimension( Math.max( 0, Math.min( 999, bubbleRadius.value ) ), bubbleRadius.unit ),
								background: s.bubbleColor,
								color: s.bubbleIconColor,
							} }
						>
							<Icon icons={ icons } iconKey={ s.bubbleIcon } className="shaped-cart-pv-bubble-icon" />
							{ !! s.bubbleShowTotal && <span className="shaped-cart-pv-bubble-total">$63.00</span> }
							{ !! s.bubbleShowCount && (
								<span className="shaped-cart-pv-bubble-count" style={ { background: s.bubbleBadgeColor, color: s.bubbleCountColor } }>2</span>
							) }
						</div>
					) : (
						<span className="shaped-cart-pv-off">{ __( 'Turned off', 'reno-cart' ) }</span>
					) }
				</div>
			</div>
			<div className="shaped-cart-pv-trigger-box">
				<div className="shaped-cart-pv-trigger-label">{ __( 'Menu Cart', 'reno-cart' ) }</div>
				<div className="shaped-cart-pv-trigger-stage">
					{ s.menuEnable ? (
						<span className="shaped-cart-pv-menu" style={ { color: s.menuTextColor } }>
							<span className="shaped-cart-pv-menu-icon-wrap">
								<Icon
									icons={ icons }
									iconKey={ s.menuIconKey }
									className="shaped-cart-pv-menu-icon"
									style={ {
										width: formatDimension( Math.max( 14, Math.min( 100, menuIconSize.value ) ), menuIconSize.unit ),
										height: formatDimension( Math.max( 14, Math.min( 100, menuIconSize.value ) ), menuIconSize.unit ),
									} }
								/>
								{ !! s.menuShowCount && (
									<span className="shaped-cart-pv-menu-count" style={ { background: s.menuCountBg, color: s.menuCountColor } }>2</span>
								) }
							</span>
							{ !! s.menuShowTotal && <span className="shaped-cart-pv-menu-total">$63.00</span> }
						</span>
					) : (
						<span className="shaped-cart-pv-off">{ __( 'Turned off', 'reno-cart' ) }</span>
					) }
				</div>
			</div>
		</>
	);
}

export default function Preview( { values, icons, cartStep, device, setDevice, pvState, setPvState } ) {
	const isTriggers = 'triggers' === cartStep;
	const fsbEnabled = !! values.freeShippingEnable;

	// "Goal reached" only means something while the bar is on. Turning the
	// bar off while it's selected drops back to "With items", so the menu
	// never holds a value it no longer lists.
	useEffect( () => {
		if ( ! fsbEnabled && 'reached' === pvState ) {
			setPvState( 'items' );
		}
	}, [ fsbEnabled, pvState, setPvState ] );
	const isModal = ! isTriggers && 'modal' === values.cartOpen;
	const bodyStyle = isTriggers
		? undefined
		: isModal
			? { justifyContent: 'center', alignItems: 'center' }
			// A side drawer sits flush against the stage's edge — no outer
			// padding, so it actually touches the edge like the real thing.
			: { justifyContent: 'left' === values.cartSide ? 'flex-start' : 'flex-end', alignItems: 'stretch', padding: 0 };

	return (
		<aside className="shaped-cart-preview">
			<div className="shaped-cart-preview__frame">
				<div className="shaped-cart-preview__head">
					<span className="shaped-cart-preview__label">
						{ __( 'Preview', 'reno-cart' ) }
						<span className="shaped-cart-tip" tabIndex={ 0 } aria-label={ __( 'A representation of the cart, not your live theme. Open your shop with a test cart to confirm the real thing.', 'reno-cart' ) }>
							<span className="shaped-cart-tip__ico">i</span>
							<span className="shaped-cart-tip__bubble">
								{ __( 'A representation of the cart, not your live theme. Open your shop with a test cart to confirm the real thing.', 'reno-cart' ) }
							</span>
						</span>
					</span>
					<div className="shaped-cart-preview__controls">
						{ ! isTriggers && (
							<select
								className="shaped-cart-preview__state-select"
								value={ pvState }
								onChange={ ( e ) => setPvState( e.target.value ) }
								aria-label={ __( 'Preview state', 'reno-cart' ) }
							>
								<option value="items">{ __( 'With items', 'reno-cart' ) }</option>
								<option value="empty">{ __( 'Empty', 'reno-cart' ) }</option>
								{ fsbEnabled && <option value="reached">{ __( 'Goal reached', 'reno-cart' ) }</option> }
							</select>
						) }
						<span className="shaped-cart-preview__device">
							<button type="button" title="Desktop" aria-label="Desktop" className={ 'desktop' === device ? 'is-active' : '' } onClick={ () => setDevice( 'desktop' ) }>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4" width="19" height="12.5" rx="1.6" /><path d="M8.5 20.5h7M12 16.5v4" /></svg>
							</button>
							<button type="button" title="Mobile" aria-label="Mobile" className={ 'mobile' === device ? 'is-active' : '' } onClick={ () => setDevice( 'mobile' ) }>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="2.2" /><path d="M10.8 18.6h2.4" /></svg>
							</button>
						</span>
					</div>
				</div>

				<div className={ 'shaped-cart-preview__body' + ( isTriggers ? ' is-triggers' : '' ) } style={ bodyStyle }>
					{ isModal && <div className="shaped-cart-pv-overlay" /> }
					{ isTriggers ? (
						<TriggersPreview values={ values } icons={ icons } />
					) : (
						<div
							className={ isModal ? 'shaped-cart-pv-slot is-modal' : 'shaped-cart-pv-slot' }
							style={ { width: 'mobile' === device ? '300px' : '360px', maxWidth: '100%' } }
						>
							<DrawerPreview values={ values } icons={ icons } pvState={ pvState } isModal={ isModal } />
						</div>
					) }
				</div>
			</div>
		</aside>
	);
}
