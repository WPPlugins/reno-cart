/**
 * Live preview pane — a representation of the drawer/triggers rendered from
 * the current (unsaved) settings, matching the source design's preview
 * panel. Sample data only; the real storefront renders from the real cart.
 */
import { useState, useEffect, useRef } from '@wordpress/element';
import { __, _n, sprintf } from '@wordpress/i18n';
import { parseDimension, formatDimension, trimWords } from '../utils';
import PreviewItem, { SampleImage, variationRows } from './preview-item';
import PreviewQty from './preview-qty';
import { admin } from '../api';

// The design's sample items. img is a file under assets/images/preview/.
const SAMPLE_ITEMS = [
	{
		id: 'beanie',
		name: 'Merino Wool Beanie',
		variation: 'Color: Charcoal / Size: M',
		itemData: [
			{ key: 'Recipient name', value: 'Muhammad' },
			{ key: 'Gift message', value: 'Happy birthday Muhammad! Stay warm on the trails. Love, Mum & Dad' },
		],
		img: 'product-01.svg',
		unit: 24,
		reg: 28,
		pct: '15%',
		stock: null,
		disc: true,
		initQty: 2,
	},
	{
		id: 'socks',
		name: 'Trail Running Socks',
		variation: 'Color: Coffee / Size: L',
		itemData: [ { key: 'Name', value: 'Emily' } ],
		img: 'product-02.svg',
		unit: 30,
		reg: 0,
		pct: '',
		stock: 3,
		disc: false,
		initQty: 1,
	},
	{ id: 'campmug', name: 'Enamel Camp Mug', variation: '', itemData: [], img: 'product-03.svg', unit: 12, reg: 0, pct: '', stock: null, disc: false, initQty: 1 },
];
// The Qty badge Edit panel's sample options (the design's): the colors each
// variable sample comes in, and the sizes. The socks don't come in Grey / XL
// (picking one moves the other select), the beanie in Oat / L is sold out,
// and changing the socks to Black / XL fails, so every state of the panel
// can be seen.
const SAMPLE_COLORS = { beanie: [ 'Charcoal', 'Navy', 'Oat' ], socks: [ 'Coffee', 'Black', 'Grey' ] };
const SAMPLE_SIZES = [ 'S', 'M', 'L', 'XL' ];
const sampleExists = ( id, color, size ) => ! ( 'socks' === id && 'Grey' === color && 'XL' === size );
const sampleSoldOut = ( id, color, size ) => 'beanie' === id && 'Oat' === color && 'L' === size;
const sampleFails = ( id, color, size ) => 'socks' === id && 'Black' === color && 'XL' === size;
// How long the sample "Updating…" lasts, as the design.
const SAMPLE_UPDATE_MS = 900;
const SAMPLE_SHIPPING = 12;
// Sample goal, not the store's: the preview's prices are sample dollars,
// whatever the store currency. With the sample items ($90) it leaves $12.00
// to go, as the design shows.
const SAMPLE_FREE_SHIPPING_GOAL = 102;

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

function FreeShippingBar( { s, total, forceReached, line } ) {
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
				...( isHeader ? { borderBottom: line } : {} ),
				// The reached tint, check and text shade are all mixed from the
				// fill color in style.css — mirrors .shaped-cart__fsb.is-reached.
				'--shaped-cart-pv-fsb-fill': s.freeShippingFill,
				'--shaped-cart-pv-fsb-bg': s.freeShippingBg,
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
	// Sample items whose collapsed details, or Qty badge Edit panel, are open.
	const [ detOpen, setDetOpen ] = useState( {} );
	const [ editOpen, setEditOpen ] = useState( {} );
	const flip = ( setter, id ) => setter( ( m ) => ( { ...m, [ id ]: ! m[ id ] } ) );
	// The Edit panel's variation switch: the options each sample was changed
	// to, the picks not applied yet, and the samples "updating" or failed.
	const [ picked, setPicked ] = useState( {} );
	const [ drafts, setDrafts ] = useState( {} );
	const [ busy, setBusy ] = useState( {} );
	const [ failed, setFailed ] = useState( {} );
	const updateTimers = useRef( {} );
	useEffect( () => () => Object.values( updateTimers.current ).forEach( clearTimeout ), [] );
	const mark = ( setter, id, value ) => setter( ( m ) => ( { ...m, [ id ]: value } ) );

	const empty = 'empty' === pvState;
	const items = SAMPLE_ITEMS.filter( ( it ) => ! removed.includes( it.id ) ).map( ( it ) =>
		picked[ it.id ] ? { ...it, variation: 'Color: ' + picked[ it.id ].color + ' / Size: ' + picked[ it.id ].size } : it
	);

	// Close an item's Edit panel, dropping its picks.
	const closeEdit = ( id ) => {
		mark( setEditOpen, id, false );
		mark( setDrafts, id, null );
		mark( setFailed, id, false );
	};
	const toggleEdit = ( id ) => {
		if ( busy[ id ] ) {
			return;
		}
		if ( editOpen[ id ] ) {
			closeEdit( id );
		} else {
			mark( setEditOpen, id, true );
		}
	};

	// The Color and Size selects of a variable sample's Edit panel, or null.
	const switchFor = ( it ) => {
		const colors = SAMPLE_COLORS[ it.id ];
		if ( ! colors || ! it.variation ) {
			return null;
		}
		const rows = variationRows( it.variation );
		const valueOf = ( key ) => ( rows.find( ( row ) => key === row.key ) || {} ).value || '';
		const current = { color: valueOf( 'Color' ), size: valueOf( 'Size' ) };
		const draft = drafts[ it.id ] || current;
		const isBusy = !! busy[ it.id ];
		const out = sampleSoldOut( it.id, draft.color, draft.size );
		const put = ( next ) => {
			if ( isBusy ) {
				return;
			}
			mark( setDrafts, it.id, next );
			mark( setFailed, it.id, false );
		};
		const sizesOf = ( c ) => SAMPLE_SIZES.filter( ( z ) => sampleExists( it.id, c, z ) );
		const colorsOf = ( z ) => colors.filter( ( c ) => sampleExists( it.id, c, z ) );
		// A pick that doesn't come with the other one moves the other, to one
		// in stock first, as on the storefront (fitPicks() in drawer.js).
		const fit = ( next, key ) => {
			if ( sampleExists( it.id, next.color, next.size ) ) {
				return { ...next, moved: '' };
			}
			const other = 'color' === key ? 'size' : 'color';
			const choices = 'color' === key ? sizesOf( next.color ) : colorsOf( next.size );
			const pick = choices.find( ( o ) => ! sampleSoldOut( it.id, 'color' === key ? next.color : o, 'color' === key ? o : next.size ) ) || choices[ 0 ];
			return pick ? { ...next, [ other ]: pick, moved: other } : { ...next, moved: '' };
		};
		return {
			color: draft.color,
			size: draft.size,
			colors: colors.map( ( c ) => ( { value: c, off: ! sizesOf( c ).length } ) ),
			sizes: SAMPLE_SIZES.map( ( z ) => ( { value: z, off: ! colorsOf( z ).length } ) ),
			setColor: ( c ) => put( fit( { ...draft, color: c }, 'color' ) ),
			setSize: ( z ) => put( fit( { ...draft, size: z }, 'size' ) ),
			moved: draft.moved || '',
			out,
			busy: isBusy,
			error: !! failed[ it.id ] && ! isBusy,
			done: () => {
				if ( isBusy || out ) {
					return;
				}
				if ( draft.color === current.color && draft.size === current.size ) {
					closeEdit( it.id );
					return;
				}
				mark( setBusy, it.id, true );
				mark( setFailed, it.id, false );
				clearTimeout( updateTimers.current[ it.id ] );
				updateTimers.current[ it.id ] = setTimeout( () => {
					mark( setBusy, it.id, false );
					if ( sampleFails( it.id, draft.color, draft.size ) ) {
						mark( setFailed, it.id, true );
						return;
					}
					mark( setPicked, it.id, draft );
					closeEdit( it.id );
				}, SAMPLE_UPDATE_MS );
			},
		};
	};
	const qtyOf = ( it ) => Math.max( 1, Number( qty[ it.id ] ) || it.initQty );
	const bump = ( it, d ) =>
		setQty( ( m ) => ( { ...m, [ it.id ]: Math.max( 1, Math.min( 99, qtyOf( it ) + d ) ) } ) );
	const setQtyTo = ( it, n ) => setQty( ( m ) => ( { ...m, [ it.id ]: n } ) );

	const count = items.reduce( ( n, it ) => n + qtyOf( it ), 0 );
	const total = items.reduce( ( n, it ) => n + it.unit * qtyOf( it ), 0 );
	const isOpen = null === couponOpen ? 'expanded' === s.couponState : couponOpen;
	const discount = couponApplied ? Math.min( 20, total ) : 0;
	const grandTotal = Math.max( 0, total - discount + ( s.showShipping ? SAMPLE_SHIPPING : 0 ) );
	// Price with Savings, as the design works it out: the sale items'
	// savings plus the coupon (Cart_Savings on the storefront).
	const savings = items.reduce( ( n, it ) => n + ( it.reg > it.unit ? ( it.reg - it.unit ) * qtyOf( it ) : 0 ), 0 ) + discount;
	const savingsLabel = String( s.savingsLabel || '' ).trim();
	let savingsText = money( savings );
	if ( savingsLabel ) {
		savingsText = savingsLabel.includes( '{saving_amount}' ) ? savingsLabel.split( '{saving_amount}' ).join( money( savings ) ) : savingsLabel + ' ' + money( savings );
	}

	const parsedRadius = parseDimension( s.cartBtnRadius, 'px' );
	const radius = formatDimension( parsedRadius.value, parsedRadius.unit );
	const radius2 = formatDimension( Math.max( 0, parsedRadius.value - 2 ), parsedRadius.unit );

	// Cart style (drawer.css "Cart styles"): Neo-brutal draws 2px lines and a
	// frame, a header bar, items as cards and buttons with a hard shadow.
	const neo = 'neo' === s.cartStyle;
	const lineW = neo ? 2 : 1;
	const line = lineW + 'px solid ' + s.cartBorder;
	const hardShadow = neo ? '3px 3px 0 ' + s.cartBorder : undefined;
	const buttonFrame = neo ? { border: line, boxShadow: hardShadow } : {};
	// The applied-coupon colors, mixed from the savings color like drawer.css.
	const saveMix = ( pct ) => 'color-mix(in srgb, ' + s.cartSaveColor + ' ' + pct + '%, ' + s.cartBg + ')';

	// Item layout (drawer.css "Item layouts"). Classic is drawn below;
	// PreviewItem draws the others.
	const layout = s.prodLayout || 'classic';
	const thumb = Math.max( 32, Math.min( 140, parseInt( s.prodImgSize, 10 ) || 56 ) );
	const dark = 'midnight' === s.cartStyle;
	const look = { neo, line, lineW, hardShadow, radius, rad: parsedRadius.value, radUnit: parsedRadius.unit, dark };
	let itemsWrap;
	if ( 'large' === layout ) {
		itemsWrap = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '18px 14px', padding: '12px 0' };
	} else if ( 'cards' === layout || 'equation' === layout ) {
		// The panel tint behind the cards; Neo-brutal keeps the drawer color.
		itemsWrap = {
			margin: '-8px -20px',
			padding: '14px 20px',
			minHeight: 'calc(100% + 16px)',
			background: neo ? s.cartBg : ( dark ? 'rgba(255,255,255,.04)' : '#f5f6f8' ),
		};
	}

	const frameStyle = {
		background: s.cartBg,
		color: s.cartTextColor,
		boxShadow: '0 6px 20px rgba(0,0,0,.13)',
		...( neo ? { border: line } : {} ),
		// Side-right/side-left fill the full height of the preview stage,
		// flush against its edge (square corners, like a real edge-anchored
		// drawer); centre modal is a real modal instead — inset, rounded,
		// and capped short of full height, matching the storefront's own
		// max-height:85vh treatment.
		...( isModal ? { height: 'auto', maxHeight: '85%', borderRadius: '10px' } : { borderRadius: 0 } ),
	};

	const secondaryStyle = {
		border: lineW + 'px solid ' + ( neo ? s.cartBorder : s.cartFieldBorder ),
		boxShadow: hardShadow,
		background: s.cartBtn2Bg,
		color: s.cartBtn2Color,
		borderRadius: radius2,
	};

	const isEmpty = empty || 0 === items.length;
	const fsbOn = !! s.freeShippingEnable && ! isEmpty;
	// "Goal reached" preview state: the same sample cart, with the bar shown
	// as reached whatever the sample total.
	const fsbReached = 'reached' === pvState;
	// Measured like WooCommerce's Free shipping method: after the discount.
	const fsbTotal = Math.max( 0, total - discount );
	// The line above Total needs a row to divide it from (drawer.css).
	const totalDivided = !! s.showSubtotal || !! couponApplied || !! s.showShipping || ( fsbOn && 'subtotal' === s.freeShippingPlacement );

	return (
		<div className="shaped-cart-pv-frame" style={ frameStyle }>
			<div
				className="shaped-cart-pv-head"
				style={ { borderBottom: line, ...( neo ? { background: s.cartHdrBg, color: s.cartHdrText } : {} ) } }
			>
				<span className="shaped-cart-pv-heading">
					{ !! s.hdrShowIcon && <Icon icons={ icons } iconKey={ s.hdrIconKey } className="shaped-cart-pv-heading-icon" /> }
					{ s.hdrTitle }{ s.hdrShowCount ? ' (' + ( isEmpty ? 0 : count ) + ')' : '' }
				</span>
				<button type="button" aria-label="Close cart" className="shaped-cart-pv-close" style={ { color: neo ? s.cartHdrText : s.cartTextColor } }>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg>
				</button>
			</div>

			{ fsbOn && 'header' === s.freeShippingPlacement && <FreeShippingBar s={ s } total={ fsbTotal } forceReached={ fsbReached } line={ line } /> }

			{ isEmpty ? (
				<div className="shaped-cart-pv-empty">
					<span className="shaped-cart-pv-empty-icon" style={ { color: s.cartTextMuted } }>
						{ /* With the heading icon set to None, the brand icon, as on the storefront. */ }
						<Icon icons={ icons } iconKey={ 'none' === s.hdrIconKey ? 'shaped' : s.hdrIconKey } />
					</span>
					<div className="shaped-cart-pv-empty-heading">{ s.emptyHeading }</div>
					<div className="shaped-cart-pv-empty-message" style={ { color: s.cartTextMuted } }>{ s.emptyMessage }</div>
					{ !! String( s.emptyButton || '' ).trim() && (
						<button
							type="button"
							className="shaped-cart-pv-empty-btn"
							style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor, ...buttonFrame } }
						>
							{ s.emptyButton }
						</button>
					) }
				</div>
			) : (
				<>
					<div className="shaped-cart-pv-items">
						<div className="shaped-cart-pv-items-wrap" style={ itemsWrap }>
						{ items.map( ( it, i ) => {
							if ( 'classic' !== layout ) {
								return (
									<PreviewItem
										key={ it.id }
										layout={ layout }
										it={ it }
										index={ i }
										count={ items.length }
										s={ s }
										look={ look }
										qty={ qtyOf( it ) }
										money={ money }
										bump={ ( d ) => bump( it, d ) }
										setQty={ ( n ) => setQtyTo( it, n ) }
										remove={ () => setRemoved( ( r ) => [ ...r, it.id ] ) }
										detOpen={ !! detOpen[ it.id ] }
										toggleDet={ () => flip( setDetOpen, it.id ) }
										editOpen={ !! editOpen[ it.id ] }
										toggleEdit={ () => toggleEdit( it.id ) }
										variationSwitch={ switchFor( it ) }
									/>
								);
							}

							const regularOn = !! s.showRegular && !! it.reg;
							const variationOn = !! s.prodShowVariation && !! it.variation;
							const saveOn = !! s.prodSavings && it.disc;
							const itemDataOn = !! s.prodShowItemData && it.itemData.length > 0;
							const stockOn = !! s.prodLowStock && null != it.stock && it.stock <= ( Number( s.stockThreshold ) || 0 );
							const saveText = String( s.savingsText || '' )
								.replace( '{saving_percentage}', it.pct )
								.replace( '{saving_amount}', money( it.reg - it.unit ) );
							const stockText = String( s.stockText || '' ).replace( '{qty}', String( it.stock ) );
							const name = trimWords( it.name, s.prodNameWords );
							// "Collapse item details" hides the variation and custom details.
							const collapse = !! s.prodCollapseDetails && ( variationOn || itemDataOn );
							const detailsShown = ! collapse || !! detOpen[ it.id ];

							return (
								<div
									key={ it.id }
									className="shaped-cart-pv-item"
									style={
										neo
											? {
												padding: '12px',
												margin: ( 0 === i ? '8px' : '0' ) + ' 0 10px',
												background: s.cartItemBg,
												border: line,
												borderRadius: Math.min( parsedRadius.value, 14 ) + parsedRadius.unit,
												boxShadow: hardShadow,
											}
											: { borderBottom: i === items.length - 1 ? 'none' : line }
									}
								>
									<div className="shaped-cart-pv-item-thumb-wrap">
										<div
											className="shaped-cart-pv-item-thumb"
											style={ { width: thumb + 'px', height: thumb + 'px', ...( neo ? { border: line } : {} ) } }
										>
											<SampleImage file={ it.img } />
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
											<span className="shaped-cart-pv-item-name" title={ name !== it.name ? it.name : undefined }>{ name }</span>
											<div className="shaped-cart-pv-item-price">
												{ regularOn && <span className="shaped-cart-pv-item-regular" style={ { color: s.regularColor } }>{ money( it.reg ) }</span> }
												<span className="shaped-cart-pv-item-current">{ money( it.unit ) }</span>
											</div>
										</div>
										{ collapse && (
											<button
												type="button"
												className="shaped-cart-pv-ly-toggle"
												aria-expanded={ !! detOpen[ it.id ] }
												onClick={ () => flip( setDetOpen, it.id ) }
												style={ { color: s.cartTextMuted } }
											>
												{ detOpen[ it.id ] ? __( 'Hide details', 'reno-cart' ) : __( 'Details', 'reno-cart' ) }
												<span aria-hidden="true">{ detOpen[ it.id ] ? ' \u25b4' : ' \u25be' }</span>
											</button>
										) }
										{ ( ( variationOn && detailsShown ) || saveOn ) && (
											<div className={ 'shaped-cart-pv-item-meta' + ( variationOn && detailsShown ? ' has-variation' : '' ) }>
												{ variationOn && detailsShown && (
													<div className="shaped-cart-pv-item-variation">
														{ variationRows( it.variation ).map( ( d ) => (
															<div key={ d.key } className="shaped-cart-pv-item-data-row" style={ { color: s.cartTextMuted } }>
																<span style={ { color: s.cartTextColor } }>{ d.key }:</span> { d.value }
															</div>
														) ) }
													</div>
												) }
												{ saveOn && <span className="shaped-cart-pv-ly-save" style={ { color: s.cartSaveColor } }>{ saveText }</span> }
											</div>
										) }
										{ itemDataOn && detailsShown && (
											<div className="shaped-cart-pv-item-data">
												{ it.itemData.map( ( d ) => (
													<div key={ d.key } className="shaped-cart-pv-item-data-row" style={ { color: s.cartTextMuted } }>
														<span style={ { color: s.cartTextColor } }>{ d.key }:</span> { d.value }
													</div>
												) ) }
											</div>
										) }
										{ stockOn && (
											<div className="shaped-cart-pv-item-stock" style={ { background: s.stockBg, color: s.stockColor } }>
												{ stockText }
											</div>
										) }
										{ false !== s.prodShowQty && (
											<PreviewQty
												style={ s.qtyStyle || 'bordered' }
												qty={ qtyOf( it ) }
												bump={ ( d ) => bump( it, d ) }
												setQty={ ( n ) => setQtyTo( it, n ) }
												s={ s }
												lineW={ lineW }
												radius={ radius }
												dark={ dark }
												className="shaped-cart-pv-classic-qty"
											/>
										) }
									</div>
								</div>
							);
						} ) }
						</div>
					</div>

					<div className="shaped-cart-pv-footer" style={ { borderTop: line } }>
						{ !! s.couponEnable && (
							<div className="shaped-cart-pv-coupon" style={ { borderBottom: line } }>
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
												borderColor: s.cartFieldBorder,
												borderWidth: lineW,
												background: 'transparent',
												color: s.cartTextColor,
												// ::placeholder can't be styled inline — read by style.css.
												'--shaped-cart-pv-placeholder': s.cartTextMuted,
											} }
										/>
										<button
											type="button"
											style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor, ...buttonFrame } }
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
									<span
										className="shaped-cart-pv-coupon-chip"
										style={ { border: lineW + 'px dashed ' + saveMix( 55 ), background: saveMix( 10 ) } }
									>
										{ couponApplied }
										<button
											type="button"
											aria-label="Remove coupon"
											style={ { background: saveMix( 18 ), color: s.cartSaveColor } }
											onClick={ () => setCouponApplied( '' ) }
										>
											<span className="dashicons dashicons-no-alt" />
										</button>
									</span>
								</div>
								<span dir="ltr" className="shaped-cart-pv-discount" style={ { color: s.cartSaveColor } }>− { money( discount ) }</span>
							</div>
						) }

						{ !! s.showShipping && (
							<div className="shaped-cart-pv-row">
								<span>{ s.shippingLabel }</span>
								<span>{ money( SAMPLE_SHIPPING ) }</span>
							</div>
						) }

						{ fsbOn && 'subtotal' === s.freeShippingPlacement && <FreeShippingBar s={ s } total={ fsbTotal } forceReached={ fsbReached } line={ line } /> }

						{ !! s.showTotal && (
							<div className="shaped-cart-pv-row is-total" style={ totalDivided ? { paddingTop: '10px', borderTop: lineW + 'px solid ' + s.cartFieldBorder } : undefined }>
								<span>{ s.totalLabel }</span>
								<span className="shaped-cart-pv-total-amounts">
									<span className="shaped-cart-pv-item-current">{ money( grandTotal ) }</span>
									{ 'regularSale' === s.totalStyle && savings > 0 && (
										<span className="shaped-cart-pv-savings" style={ { color: s.cartSaveColor } }>{ savingsText }</span>
									) }
								</span>
							</div>
						) }

						<div className="shaped-cart-pv-note" style={ { color: s.cartTextMuted } }>{ s.sumNote }</div>

						<button
							type="button"
							className="shaped-cart-pv-checkout"
							style={ { borderRadius: radius, background: s.cartBtnBg, color: s.cartBtnColor, ...buttonFrame } }
						>
							{ s.checkoutLabel }{ s.checkoutTotal ? ' · ' + money( grandTotal ) : '' }
						</button>

						{ ( s.continueShopping || s.viewCartLink ) && (
							<div className="shaped-cart-pv-secondary">
								{ !! s.continueShopping && (
									<button type="button" style={ secondaryStyle }>
										{ s.continueLabel }
									</button>
								) }
								{ !! s.viewCartLink && (
									<button type="button" style={ secondaryStyle }>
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

// The floating cart's sample cart: two items (the design's), and its
// subtotal and total.
const FC_SAMPLE_THUMBS = [ 'product-01.svg', 'product-02.svg' ];
const FC_THUMB_TINTS = [ '#eef1f5', '#f3ede4', '#e7f0ec', '#efe9f4' ];

/**
 * A length setting in preview pixels: px as is, a percentage as that share
 * of `of`, em and rem at 16px.
 *
 * @param {string} value Dimension string, e.g. "56px", "50%".
 * @param {number} of    What a percentage is a share of.
 * @return {number} Pixels.
 */
function previewPx( value, of ) {
	const d = parseDimension( value, 'px' );
	if ( '%' === d.unit ) {
		return ( of * d.value ) / 100;
	}
	if ( 'em' === d.unit || 'rem' === d.unit ) {
		return d.value * 16;
	}
	return d.value;
}

const clamp = ( value, min, max ) => Math.max( min, Math.min( max, value ) );

/**
 * The floating cart in the chosen style, from the unsaved settings, with
 * the sizes the design's preview uses (bubblePreview()): the circle from 28
 * to 84px, the other styles 36 to 72px tall. The radius is capped at half
 * the height and the buttons inside are 6px rounder-in, as on the storefront.
 *
 * @param {Object}  props
 * @param {Object}  props.s       Settings.
 * @param {Array}   props.icons   Icon registry.
 * @param {string}  props.pvState Preview state: "Goal reached" fills the ring.
 * @param {boolean} props.tip     Whether the ring's tooltip shows.
 */
function FloatingCart( { s, icons, pvState, tip } ) {
	const fc = s.bubbleStyle || 'circle';
	const size = clamp( previewPx( s.bubbleSize, 0 ) || 56, 28, 84 );
	const h = clamp( size, 36, 72 );
	const r = Math.max( 0, previewPx( s.bubbleRadius, size ) );
	const outerR = Math.min( r, ( 'circle' === fc ? size : h ) / 2 );
	const innerR = Math.max( 0, outerR - 6 );
	const bw = clamp( parseInt( s.bubbleBorderWidth, 10 ) || 0, 0, 8 );
	const border = bw ? bw + 'px solid ' + s.bubbleBorderColor : 'none';
	const hasIcon = 'none' !== s.bubbleIcon;
	const count = !! s.bubbleShowCount;
	const total = !! s.bubbleShowTotal;
	const totalText = 'total' === s.bubbleTotalType ? '$68.00' : '$63.00';
	/* translators: %d: number of items in the cart. */
	const itemsText = sprintf( _n( '%d item', '%d items', 2, 'reno-cart' ), 2 );
	const icon = ( px ) => hasIcon && <Icon icons={ icons } iconKey={ s.bubbleIcon } className="shaped-cart-pv-bubble-icon" style={ { width: px + 'px', height: px + 'px' } } />;
	const totalEl = <span className="shaped-cart-pv-bubble-total">{ totalText }</span>;
	const sep = <span aria-hidden="true">{ ' · ' }</span>;

	if ( 'pill' === fc ) {
		return (
			<div className="shaped-cart-pv-fc is-pill" style={ { height: h, borderRadius: outerR, background: s.bubbleColor, color: s.bubbleIconColor, border } }>
				{ icon( Math.round( h * 0.42 ) ) }
				{ ( count || total ) && (
					<>
						{ hasIcon && <span className="shaped-cart-pv-fc-divider" style={ { height: Math.round( h * 0.4 ) } } /> }
						<span className="shaped-cart-pv-fc-info">
							{ count && <span className="shaped-cart-pv-fc-items">{ itemsText }</span> }
							{ total && totalEl }
						</span>
					</>
				) }
			</div>
		);
	}

	if ( 'tab' === fc ) {
		const left = 'ml' === s.bubblePosition || 'bl' === s.bubblePosition;
		const tr = Math.min( r, 16 ) + 'px';
		return (
			<div
				className="shaped-cart-pv-fc is-tab"
				style={ {
					borderRadius: left ? `0 ${ tr } ${ tr } 0` : `${ tr } 0 0 ${ tr }`,
					background: s.bubbleColor,
					color: s.bubbleIconColor,
					border,
					[ left ? 'borderLeft' : 'borderRight' ]: 'none',
				} }
			>
				{ icon( 18 ) }
				<span className="shaped-cart-pv-fc-tab-text">
					{ s.bubbleTabLabel || __( 'Cart', 'reno-cart' ) }
					{ count && <>{ sep }2</> }
					{ total && <>{ sep }{ totalText }</> }
				</span>
			</div>
		);
	}

	if ( 'card' === fc ) {
		return (
			<div className="shaped-cart-pv-fc is-card" style={ { borderRadius: Math.min( r, 24 ), background: s.bubbleSurface, border } }>
				<span className="shaped-cart-pv-fc-card-top" style={ { background: s.bubbleColor, color: s.bubbleIconColor } }>
					{ icon( 26 ) }
					{ count && <span className="shaped-cart-pv-fc-card-items">{ itemsText }</span> }
				</span>
				{ total && (
					<span className="shaped-cart-pv-fc-card-total" style={ { background: s.bubbleSurface, color: s.bubbleSurfaceText } }>
						{ totalText }
					</span>
				) }
			</div>
		);
	}

	if ( 'stack' === fc ) {
		const d = h - 16;
		const thumbR = `min(50%, ${ innerR }px)`;
		const ring = '0 0 0 2px ' + s.bubbleSurface;
		return (
			<div className="shaped-cart-pv-fc is-stack" style={ { height: h, borderRadius: outerR, background: s.bubbleSurface, color: s.bubbleSurfaceText, border } }>
				<span className="shaped-cart-pv-fc-thumbs">
					{ FC_SAMPLE_THUMBS.map( ( file, i ) => (
						<span
							key={ file }
							className="shaped-cart-pv-fc-thumb"
							style={ {
								width: d,
								height: d,
								borderRadius: thumbR,
								marginLeft: i ? -Math.round( d / 3 ) : 0,
								backgroundColor: FC_THUMB_TINTS[ i % 4 ],
								backgroundImage: `url(${ ( admin.pluginUrl || '' ) + 'assets/images/preview/' + file })`,
								boxShadow: ring,
								zIndex: i + 1,
							} }
						/>
					) ) }
				</span>
				{ total && totalEl }
				<span className="shaped-cart-pv-fc-arrow" style={ { width: h - 12, height: h - 12, borderRadius: thumbR, background: s.bubbleColor, color: s.bubbleIconColor } }>
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<path d="M6 12h12M13 7l5 5-5 5" />
					</svg>
				</span>
			</div>
		);
	}

	if ( 'capsule' === fc ) {
		return (
			<div className="shaped-cart-pv-fc is-capsule" style={ { height: h, borderRadius: outerR, background: s.bubbleSurface, color: s.bubbleSurfaceText, border } }>
				<span className="shaped-cart-pv-fc-cap-text">
					{ count && itemsText }
					{ count && total && sep }
					{ total && <strong>{ totalText }</strong> }
				</span>
				<span className="shaped-cart-pv-fc-cap-btn" style={ { height: h - 12, borderRadius: innerR, background: s.bubbleColor, color: s.bubbleIconColor } }>
					{ s.bubbleCapLabel || __( 'View cart', 'reno-cart' ) }
				</span>
			</div>
		);
	}

	// Classic circle; with the total it widens into a pill.
	return (
		<div
			className={ 'shaped-cart-pv-bubble' + ( tip ? ' is-tip' : '' ) }
			style={ {
				height: size,
				width: total ? 'auto' : size,
				gap: total ? 8 : 0,
				padding: total ? '0 ' + Math.round( size / 3.4 ) + 'px' : 0,
				borderRadius: total ? outerR : r,
				background: s.bubbleColor,
				color: s.bubbleIconColor,
				border,
			} }
		>
			{ hasRing( s ) && <FreeShippingRing s={ s } size={ size } border={ bw } reached={ 'reached' === pvState } /> }
			{ icon( Math.round( size * 0.42 ) ) }
			{ ! hasIcon && count && <span className="shaped-cart-pv-bubble-count-center">2</span> }
			{ total && totalEl }
			{ hasIcon && count && (
				<span className="shaped-cart-pv-bubble-count" style={ { background: s.bubbleBadgeColor, color: s.bubbleCountColor } }>2</span>
			) }
		</div>
	);
}

/**
 * Whether the free shipping ring shows around the floating cart, as on the
 * storefront (Triggers::has_ring()).
 *
 * @param {Object} s Settings.
 * @return {boolean} Whether it shows.
 */
function hasRing( s ) {
	return !! s.bubbleEnable && !! s.freeShippingEnable && !! s.freeShippingRing && 'circle' === ( s.bubbleStyle || 'circle' ) && ! s.bubbleShowTotal;
}

/**
 * The free shipping ring (the design's: 3px outside the button, 4px stroke,
 * from 12 o'clock) at the sample cart's 62%, or full for "Goal reached", and
 * its tooltip, lined up with the ring's outer side.
 *
 * @param {Object}  props
 * @param {Object}  props.s       Settings.
 * @param {number}  props.size    The button's preview size.
 * @param {number}  props.border  Its border width.
 * @param {boolean} props.reached "Goal reached".
 */
function FreeShippingRing( { s, size, border, reached } ) {
	const d = size + 14;
	const r = ( d - 4 ) / 2;
	const left = 'bl' === s.bubblePosition || 'ml' === s.bubblePosition;
	// The design's sample: $12.00 to go, 62% of the ring.
	const text = inlineLabelHtml( reached ? s.freeShippingReachedText : s.freeShippingRingTipText, money( 12 ) ).replace( /<\/?(?:strong|b|em|i)>/g, '' );

	return (
		<>
			<svg className="shaped-cart-pv-ring" width={ d } height={ d } viewBox={ `0 0 ${ d } ${ d }` } aria-hidden="true" style={ { inset: -7 - border } }>
				<circle cx={ d / 2 } cy={ d / 2 } r={ r } fill="none" stroke={ s.freeShippingTrack } strokeWidth="4" />
				<circle cx={ d / 2 } cy={ d / 2 } r={ r } fill="none" stroke={ s.freeShippingFill } strokeWidth="4" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={ reached ? 0 : 38 } />
			</svg>
			{ !! s.freeShippingRingTip && (
				<span
					className={ 'shaped-cart-pv-tip' + ( left ? ' is-left' : '' ) }
					role="tooltip"
					style={ { [ left ? 'left' : 'right' ]: -7 - border, bottom: `calc(100% + ${ 15 + border }px)` } }
					// eslint-disable-next-line react/no-danger -- escaped by inlineLabelHtml(); its emphasis tags are removed.
					dangerouslySetInnerHTML={ { __html: text } }
				/>
			) }
		</>
	);
}

/**
 * Where the floating cart sits in its stage: the chosen corner or edge for
 * the circle, the pill and the stack; flush to the edge for Side tab; the
 * edge gap or the offset for Card; bottom center for Bottom capsule.
 *
 * @param {Object} s Settings.
 * @return {Object} Inline style for the stage.
 */
function floatingCartStage( s ) {
	const fc = s.bubbleStyle || 'circle';
	const left = 'ml' === s.bubblePosition || 'bl' === s.bubblePosition;
	const side = left ? 'flex-start' : 'flex-end';

	if ( 'tab' === fc ) {
		return { justifyContent: side, alignItems: 'center', padding: '24px 0' };
	}
	if ( 'card' === fc ) {
		const bottom = 'br' === s.bubblePosition || 'bl' === s.bubblePosition;
		const ox = clamp( previewPx( s.bubbleOffsetX, 0 ), 0, 60 );
		const oy = clamp( previewPx( s.bubbleOffsetY, 0 ), 0, 60 );
		return { justifyContent: side, alignItems: bottom ? 'flex-end' : 'center', padding: `${ bottom ? oy : 24 }px ${ ox }px` };
	}
	if ( 'capsule' === fc ) {
		return { justifyContent: 'center', alignItems: 'flex-end' };
	}
	return BUBBLE_POSITION_ALIGN[ s.bubblePosition ] || BUBBLE_POSITION_ALIGN.br;
}

/**
 * Pulse the preview's floating cart (the design's afterAdd()).
 *
 * @param {Element} button The floating cart.
 */
function pulseFloatingCart( button ) {
	button.animate( [ { transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.4 }, { transform: 'scale(1)' } ], { duration: 360, easing: 'cubic-bezier(.65,0,.35,1)' } );
}

/**
 * The design's playFly(): the sample product flies from the stage's top
 * left corner into the floating cart on three nested layers (X, Y and the
 * image), as the storefront plays it, then the floating cart pulses.
 *
 * @param {Element}  stage    The Floating Cart stage.
 * @param {number}   duration 550 (Fast) or 800 (Normal) ms.
 * @param {Function} landed   Called with the pulse.
 */
function playFly( stage, duration, landed ) {
	const button = stage.querySelector( '.shaped-cart-pv-fc, .shaped-cart-pv-bubble' );
	if ( ! button || ! button.animate ) {
		return;
	}
	if ( window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
		pulseFloatingCart( button );
		landed();
		return;
	}

	const size = 64;
	const start = 16;
	const sr = stage.getBoundingClientRect();
	const tr = button.getBoundingClientRect();
	const dx = tr.left - sr.left + tr.width / 2 - ( start + size / 2 );
	const dy = tr.top - sr.top + tr.height / 2 - ( start + size / 2 );
	const lift = Math.min( 56, size * 0.28 );

	const x = document.createElement( 'div' );
	const y = document.createElement( 'div' );
	const image = document.createElement( 'div' );
	x.className = 'shaped-cart-pv-fly';
	y.className = 'shaped-cart-pv-fly-y';
	image.className = 'shaped-cart-pv-fly-img';
	image.style.backgroundImage = 'url(' + ( admin.pluginUrl || '' ) + 'assets/images/preview/product-01.svg)';
	y.appendChild( image );
	x.appendChild( y );
	stage.appendChild( x );

	x.animate( [ { transform: 'translateX(0)' }, { transform: 'translateX(' + dx + 'px)' } ], { duration, easing: 'cubic-bezier(.37,0,.63,1)', fill: 'forwards' } );
	y.animate(
		[
			{ transform: 'translateY(0)', easing: 'cubic-bezier(.61,1,.88,1)' },
			{ transform: 'translateY(' + -lift + 'px)', offset: 0.3, easing: 'cubic-bezier(.12,0,.39,0)' },
			{ transform: 'translateY(' + dy + 'px)' },
		],
		{ duration, fill: 'forwards' }
	);
	const flight = image.animate(
		[
			{ transform: 'scale(1)', opacity: 1, borderRadius: '10px' },
			{ transform: 'scale(.15)', opacity: 0.7, borderRadius: '50%' },
		],
		{ duration, easing: 'cubic-bezier(.37,0,.63,1)', fill: 'forwards' }
	);
	flight.onfinish = () => {
		x.remove();
		if ( button.isConnected ) {
			pulseFloatingCart( button );
			landed();
		}
	};
}

function TriggersPreview( { values: s, icons, pvState } ) {
	const menuIconSize = parseDimension( s.menuIconSize, 'px' );
	const fcStage = useRef( null );
	const flyOn = !! s.bubbleEnable && !! s.bubbleFly && ! s.autoOpen;
	const tipOn = hasRing( s ) && !! s.freeShippingRingTip;
	const [ tip, setTip ] = useState( false );
	const tipTimer = useRef( null );

	useEffect( () => () => clearTimeout( tipTimer.current ), [] );

	// The tooltip after an add, for 3s: with the pulse when Fly is on, at
	// once without it (the storefront pulses only with Fly on).
	const showTip = () => {
		if ( ! tipOn ) {
			return;
		}
		setTip( true );
		clearTimeout( tipTimer.current );
		tipTimer.current = setTimeout( () => setTip( false ), 3000 );
	};
	const simulate = () => {
		if ( flyOn && fcStage.current ) {
			playFly( fcStage.current, 'normal' === s.bubbleFlySpeed ? 800 : 550, showTip );
		} else {
			showTip();
		}
	};

	return (
		<>
			<div className="shaped-cart-pv-trigger-box">
				<div className="shaped-cart-pv-trigger-label">
					{ __( 'Floating Cart', 'reno-cart' ) }
					{ ( flyOn || tipOn ) && (
						<button type="button" className="shaped-cart-pv-simulate" onClick={ simulate }>
							<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
								<path d="M2 1.2v7.6L8.6 5z" fill="currentColor" />
							</svg>
							{ __( 'Simulate add to cart', 'reno-cart' ) }
						</button>
					) }
				</div>
				<div ref={ fcStage } className="shaped-cart-pv-trigger-stage is-floating" style={ s.bubbleEnable ? floatingCartStage( s ) : undefined }>
					{ s.bubbleEnable ? <FloatingCart s={ s } icons={ icons } pvState={ pvState } tip={ tip && tipOn } /> : <span className="shaped-cart-pv-off">{ __( 'Turned off', 'reno-cart' ) }</span> }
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
						<TriggersPreview values={ values } icons={ icons } pvState={ pvState } />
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
