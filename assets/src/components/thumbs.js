/**
 * Thumbnails for the ChoiceCards pickers: tiny drawings of each choice in
 * its own colors. Decorative (the card's name is the label), so they're
 * plain spans with inline styles taken from the design.
 */
import { CART_STYLES } from '../data';

/**
 * A mini drawer in a cart style's preset colors: header, two item rows and
 * the checkout button (styles() in the design). Neo-brutal gets its header
 * bar, 2px lines, card rows and hard shadows.
 *
 * @param {Object} props
 * @param {string} props.id Style id (a CART_STYLES key).
 */
export function StyleThumb( { id } ) {
	const c = CART_STYLES[ id ];
	const neo = 'neo' === id;
	const line = ( neo ? 2 : 1 ) + 'px solid ' + c.cartBorder;
	const btnRadius = parseInt( c.cartBtnRadius, 10 ) || 0;
	const radius = Math.min( btnRadius, 6 ) + 'px';
	const shadow = neo ? '2px 2px 0 ' + c.cartBorder : 'none';
	const soft =
		'color-mix(in srgb, ' + c.cartTextMuted + ' 35%, ' + c.cartBg + ')';

	const frame = {
		background: c.cartBg,
		border: neo
			? line
			: '1px solid ' + ( 'midnight' === id ? c.cartBg : '#e6e7e9' ),
	};
	const header = {
		background: neo ? c.cartHdrBg : 'transparent',
		borderBottom: line,
	};
	const row = {
		padding: neo ? '3px' : '1px 0',
		borderRadius: neo ? radius : 0,
		background: neo ? c.cartItemBg : 'transparent',
		border: neo ? line : 'none',
		boxShadow: shadow,
	};
	const square = {
		borderRadius: Math.min( btnRadius, 3 ) + 'px',
		background: soft,
	};

	return (
		<span className="shaped-cart-style-thumb" style={ frame }>
			<span className="shaped-cart-style-thumb__hdr" style={ header }>
				<span
					className="shaped-cart-style-thumb__bar"
					style={ {
						background: neo ? c.cartHdrText : c.cartTextColor,
					} }
				/>
			</span>
			{ [ 'auto', '55%' ].map( ( width ) => (
				<span
					key={ width }
					className="shaped-cart-style-thumb__row"
					style={ row }
				>
					<span
						className="shaped-cart-style-thumb__sq"
						style={ square }
					/>
					<span
						className="shaped-cart-style-thumb__ln"
						style={ {
							flex:
								'auto' === width ? '1 1 auto' : '0 0 ' + width,
							background: c.cartTextColor,
						} }
					/>
				</span>
			) ) }
			<span
				className="shaped-cart-style-thumb__btn"
				style={ {
					borderRadius: radius,
					background: c.cartBtnBg,
					border: neo ? line : 'none',
					boxShadow: shadow,
				} }
			/>
		</span>
	);
}

const IMG = '#dfe3e8';
const DK = '#4b4f56';
const LT = '#c9cdd3';

/**
 * One drawn part of a layout thumbnail, absolutely placed in the stage.
 *
 * @param {Object} style Placement and look.
 * @return {Object} Inline style.
 */
const part = ( style ) => ( {
	position: 'absolute',
	display: 'block',
	boxSizing: 'border-box',
	...style,
} );

const bar = ( left, top, width, color, extra = {} ) =>
	part( {
		left,
		top: top + 'px',
		width,
		height: '3px',
		borderRadius: '2px',
		background: color,
		...extra,
	} );
const stepper = ( left, top ) =>
	part( {
		left,
		top: top + 'px',
		width: '17px',
		height: '6px',
		border: '1px solid #b5b9bf',
		borderRadius: '2px',
	} );
const divider = part( {
	left: '8px',
	right: '8px',
	top: '36px',
	height: '1px',
	background: '#e6e7e9',
} );
const cardBox = ( top ) =>
	part( {
		left: '6px',
		right: '6px',
		top: top - 4 + 'px',
		height: '27px',
		borderRadius: '5px',
		background: '#fff',
		border: '1px solid #e1e4e8',
	} );
const xMark = ( right, top ) =>
	[ 45, -45 ].map( ( deg ) =>
		part( {
			right,
			top: top + 'px',
			width: '9px',
			height: '1.6px',
			background: DK,
			transform: 'rotate(' + deg + 'deg)',
		} )
	);
// Image, name and meta lines of a plain row.
const rowBase = ( y, r = 3 ) => [
	part( {
		left: '8px',
		top: y + 'px',
		width: '18px',
		height: '18px',
		borderRadius: r + 'px',
		background: IMG,
	} ),
	bar( '32px', y + 1, '38%', DK ),
	bar( '32px', y + 7, '22%', LT ),
];
const ROWS = [ 10, 41 ];

/**
 * The parts of each layout's thumbnail (layoutsRow() in the design).
 *
 * @param {string} id     Layout id.
 * @param {string} accent The Qty badge layout's link color.
 * @return {Object[]} Inline styles, one per part.
 */
function layoutParts( id, accent ) {
	switch ( id ) {
		case 'cards':
			return ROWS.flatMap( ( y ) => [
				cardBox( y ),
				part( {
					left: '10.5px',
					top: y + 0.5 + 'px',
					width: '18px',
					height: '18px',
					borderRadius: '4px',
					background: IMG,
				} ),
				bar( '35px', y + 1, '36%', DK ),
				bar( '35px', y + 7, '20%', LT ),
				stepper( '35px', y + 13 ),
				bar( 'auto', y + 14, '12px', DK, { right: '10.5px' } ),
			] );
		case 'large':
			return [
				part( {
					left: '8px',
					top: '8px',
					width: 'calc(50% - 12px)',
					height: '30px',
					borderRadius: '4px',
					background: IMG,
				} ),
				part( {
					left: 'calc(50% + 4px)',
					top: '8px',
					width: 'calc(50% - 12px)',
					height: '30px',
					borderRadius: '4px',
					background: IMG,
				} ),
				bar( '8px', 43, 'calc(50% - 22px)', DK ),
				bar( 'calc(50% + 4px)', 43, 'calc(50% - 22px)', DK ),
				stepper( '8px', 52 ),
				stepper( 'calc(50% + 4px)', 52 ),
				bar( 'calc(50% - 18px)', 53, '10px', DK ),
				bar( 'auto', 53, '10px', DK, { right: '8px' } ),
			];
		case 'equation':
			return ROWS.flatMap( ( y ) => [
				cardBox( y ),
				part( {
					left: '10px',
					top: y + 'px',
					width: '18px',
					height: '18px',
					borderRadius: '4px',
					background: '#fff',
					border: '1px solid ' + LT,
				} ),
				bar( '34px', y + 2, '36%', DK ),
				stepper( '34px', y + 10 ),
				bar( '55px', y + 12, '10px', LT, {
					height: '2px',
					borderRadius: '1px',
				} ),
				bar( '68px', y + 11, '12px', DK ),
				...xMark( '12px', y + 8 ),
			] );
		case 'qtybadge':
			return [
				...ROWS.flatMap( ( y ) => [
					...rowBase( y, 4 ),
					part( {
						left: '21px',
						top: y - 3 + 'px',
						width: '8px',
						height: '8px',
						borderRadius: '50%',
						background: '#5f6368',
						boxShadow: '0 0 0 1.5px #fff',
					} ),
					part( {
						left: '32px',
						top: y + 14 + 'px',
						width: '8px',
						height: '1.6px',
						background: accent,
					} ),
					part( {
						left: '43px',
						top: y + 14 + 'px',
						width: '12px',
						height: '1.6px',
						background: accent,
					} ),
					bar( 'auto', y + 1, '14px', DK, { right: '8px' } ),
				] ),
				divider,
			];
		case 'side':
			return [
				...ROWS.flatMap( ( y ) => [
					...rowBase( y ),
					stepper( '32px', y + 13 ),
					part( {
						right: '8px',
						top: y + 3 + 'px',
						width: '12px',
						height: '12px',
						borderRadius: '3px',
						background: '#fde2e0',
					} ),
					part( {
						right: '11px',
						top: y + 8 + 'px',
						width: '6px',
						height: '2px',
						borderRadius: '1px',
						background: '#c62828',
					} ),
				] ),
				divider,
			];
		case 'editorial':
			return [
				...[ 8, 40 ].flatMap( ( y ) => [
					part( {
						left: '8px',
						top: y + 'px',
						width: '24px',
						height: '24px',
						background: IMG,
					} ),
					bar( '38px', y + 1, '40%', DK, { borderRadius: '1px' } ),
					bar( '38px', y + 7, '18%', LT, {
						height: '2.5px',
						borderRadius: '1px',
					} ),
					bar( '38px', y + 12, '14px', DK, { borderRadius: '1px' } ),
					part( {
						left: '38px',
						top: y + 18 + 'px',
						width: '18px',
						height: '6px',
						background: '#e6e7ea',
					} ),
					part( {
						left: '61px',
						top: y + 21 + 'px',
						width: '12px',
						height: '1.5px',
						background: DK,
					} ),
				] ),
				divider,
			];
		default:
			return [
				...ROWS.flatMap( ( y ) => [
					...rowBase( y ),
					stepper( '32px', y + 13 ),
					bar( 'auto', y + 1, '14px', DK, { right: '8px' } ),
				] ),
				divider,
			];
	}
}

/**
 * A sketch of an item layout: two items drawn in grey bars (layoutsRow()
 * in the design).
 *
 * @param {Object} props
 * @param {string} props.id     Layout id.
 * @param {string} props.accent Link color for the Qty badge sketch.
 */
export function LayoutThumb( { id, accent } ) {
	const tinted = 'cards' === id || 'equation' === id;
	return (
		<span
			className="shaped-cart-layout-thumb"
			style={ { background: tinted ? '#eef0f3' : '#f7f8fa' } }
		>
			{ layoutParts( id, accent ).map( ( style, i ) => (
				<span key={ i } style={ style } />
			) ) }
		</span>
	);
}

const QTY_LINE = '1px solid #c3c6cb';
const QTY_CELL = {
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
};

/**
 * The design's minus or plus glyph for the quantity thumbnails.
 *
 * @param {Object}  props
 * @param {boolean} [props.plus] Plus instead of minus.
 */
function QtyGlyph( { plus = false } ) {
	return (
		<svg
			width="10"
			height="10"
			viewBox="0 0 12 12"
			aria-hidden="true"
			style={ { display: 'block' } }
		>
			<path
				d={ plus ? 'M2 6h8M6 2v8' : 'M2 6h8' }
				stroke="currentColor"
				strokeWidth="1.6"
				strokeLinecap="round"
			/>
		</svg>
	);
}

/**
 * A quantity style's control, drawn small for its picker card (the design's
 * qtyRow thumbnails).
 *
 * @param {string} id     Quantity style id.
 * @param {string} accent The button color.
 */
function qtyDemo( id, accent ) {
	const muted = { ...QTY_CELL, color: '#6b6e73' };
	switch ( id ) {
		case 'pill':
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						height: '26px',
						padding: '0 2px',
						boxSizing: 'border-box',
						border: QTY_LINE,
						borderRadius: '999px',
					} }
				>
					<span style={ { ...muted, width: '22px' } }>
						<QtyGlyph />
					</span>
					<span
						style={ {
							minWidth: '18px',
							textAlign: 'center',
							fontWeight: 600,
						} }
					>
						2
					</span>
					<span style={ { ...muted, width: '22px' } }>
						<QtyGlyph plus />
					</span>
				</span>
			);
		case 'round':
		case 'accent': {
			const btn = {
				...QTY_CELL,
				width: '24px',
				height: '24px',
				boxSizing: 'border-box',
				border: QTY_LINE,
				borderRadius: 'round' === id ? '50%' : '6px',
			};
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						gap: '6px',
					} }
				>
					<span style={ btn }>
						<QtyGlyph />
					</span>
					<span style={ { fontWeight: 600 } }>2</span>
					<span
						style={
							'accent' === id
								? {
										...btn,
										border: 'none',
										background: accent,
										color: '#fff',
								  }
								: btn
						}
					>
						<QtyGlyph plus />
					</span>
				</span>
			);
		}
		case 'dropdown':
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						gap: '6px',
						height: '26px',
						padding: '0 9px',
						boxSizing: 'border-box',
						border: QTY_LINE,
						borderRadius: '5px',
					} }
				>
					Qty: 2
					<span style={ { fontSize: '9px', color: '#6b6e73' } }>
						▼
					</span>
				</span>
			);
		case 'square': {
			const btn = {
				...QTY_CELL,
				width: '22px',
				height: '24px',
				borderRadius: '4px',
				background: '#eceef1',
			};
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						gap: '3px',
					} }
				>
					<span style={ btn }>
						<QtyGlyph />
					</span>
					<span
						style={ {
							...QTY_CELL,
							width: '26px',
							height: '24px',
							boxSizing: 'border-box',
							border: QTY_LINE,
							borderRadius: '4px',
							fontWeight: 600,
						} }
					>
						2
					</span>
					<span style={ btn }>
						<QtyGlyph plus />
					</span>
				</span>
			);
		}
		case 'badge':
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						height: '24px',
						padding: '0 10px',
						borderRadius: '999px',
						background:
							'color-mix(in srgb, ' + accent + ' 14%, #fff)',
						color: accent,
						fontWeight: 700,
					} }
				>
					×2
				</span>
			);
		default:
			return (
				<span
					style={ {
						display: 'inline-flex',
						alignItems: 'center',
						border: QTY_LINE,
						borderRadius: '5px',
						overflow: 'hidden',
					} }
				>
					<span style={ { ...muted, width: '22px', height: '22px' } }>
						<QtyGlyph />
					</span>
					<span
						style={ {
							...QTY_CELL,
							width: '24px',
							height: '22px',
							borderLeft: QTY_LINE,
							borderRight: QTY_LINE,
						} }
					>
						2
					</span>
					<span style={ { ...muted, width: '22px', height: '22px' } }>
						<QtyGlyph plus />
					</span>
				</span>
			);
	}
}

/**
 * The thumbnail on a Quantity Style picker card.
 *
 * @param {Object} props
 * @param {string} props.id     Quantity style id (a QTY_STYLES entry).
 * @param {string} props.accent The button color (Accent plus and Badge).
 */
export function QtyThumb( { id, accent } ) {
	return (
		<span className="shaped-cart-qty-thumb" aria-hidden="true">
			{ qtyDemo( id, accent ) }
		</span>
	);
}

const BUBBLE_THUMB_SHADOW = '0 2px 6px rgba(16,24,40,.18)';
const fromMiddle = ( offset ) => 'calc(50% + ' + offset + 'px)';

/**
 * The design's tiny shopping bag: body and handle.
 *
 * @param {Object} body   Placement of the body.
 * @param {Object} handle Placement of the handle.
 * @param {string} color  Stroke color.
 * @return {Object[]} Two inline styles.
 */
const bag = ( body, handle, color ) => [
	part( {
		...body,
		width: '8px',
		height: '7px',
		border: '1.5px solid ' + color,
		borderRadius: '1px 1px 2px 2px',
	} ),
	part( {
		...handle,
		width: '4px',
		height: '3px',
		border: '1.5px solid ' + color,
		borderBottom: 'none',
		borderRadius: '3px 3px 0 0',
	} ),
];

/**
 * The drawn parts of each floating cart style's thumbnail (fcStylesRow()
 * in the design), in the merchant's button and icon colors.
 *
 * @param {string} id Style id.
 * @param {Object} c  Colors: accent, icon, badge.
 * @return {Object[]} Inline styles, one per part.
 */
function bubbleParts( id, c ) {
	switch ( id ) {
		case 'pill':
			return [
				part( {
					right: '8px',
					bottom: '9px',
					width: '56px',
					height: '22px',
					borderRadius: '11px',
					background: c.accent,
					boxShadow: BUBBLE_THUMB_SHADOW,
				} ),
				...bag(
					{ right: '50px', bottom: '15px' },
					{ right: '52px', bottom: '21px' },
					c.icon
				),
				part( {
					right: '44px',
					bottom: '15px',
					width: '1px',
					height: '10px',
					background: c.icon,
					opacity: 0.4,
				} ),
				part( {
					right: '18px',
					bottom: '22px',
					width: '20px',
					height: '3px',
					borderRadius: '2px',
					background: c.icon,
					opacity: 0.7,
				} ),
				part( {
					right: '22px',
					bottom: '15px',
					width: '16px',
					height: '4px',
					borderRadius: '2px',
					background: c.icon,
				} ),
			];
		case 'tab':
			return [
				part( {
					right: '0',
					top: fromMiddle( -22 ),
					width: '15px',
					height: '44px',
					borderRadius: '6px 0 0 6px',
					background: c.accent,
					boxShadow: BUBBLE_THUMB_SHADOW,
				} ),
				...bag(
					{ right: '3px', top: fromMiddle( -14 ) },
					{ right: '5px', top: fromMiddle( -17 ) },
					c.icon
				),
				part( {
					right: '6px',
					top: fromMiddle( -3 ),
					width: '3px',
					height: '17px',
					borderRadius: '2px',
					background: c.icon,
				} ),
			];
		case 'card':
			return [
				part( {
					right: '7px',
					top: fromMiddle( -23 ),
					width: '30px',
					height: '46px',
					borderRadius: '7px',
					background: '#fff',
					boxShadow: BUBBLE_THUMB_SHADOW,
					overflow: 'hidden',
				} ),
				part( {
					right: '7px',
					top: fromMiddle( -23 ),
					width: '30px',
					height: '31px',
					borderRadius: '7px 7px 0 0',
					background: c.accent,
				} ),
				...bag(
					{ right: '18px', top: fromMiddle( -15 ) },
					{ right: '20px', top: fromMiddle( -18 ) },
					c.icon
				),
				part( {
					right: '15px',
					top: fromMiddle( -4 ),
					width: '14px',
					height: '3px',
					borderRadius: '2px',
					background: c.icon,
				} ),
				part( {
					right: '14px',
					top: fromMiddle( 12 ),
					width: '16px',
					height: '4px',
					borderRadius: '2px',
					background: c.accent,
				} ),
			];
		case 'stack':
			return [
				part( {
					right: '8px',
					bottom: '9px',
					width: '58px',
					height: '24px',
					borderRadius: '12px',
					background: '#fff',
					border: '1px solid #dcdcde',
					boxShadow: BUBBLE_THUMB_SHADOW,
				} ),
				part( {
					right: '41px',
					bottom: '14px',
					width: '14px',
					height: '14px',
					borderRadius: '50%',
					background: '#d9cbb6',
					boxShadow: '0 0 0 1.5px #fff',
				} ),
				part( {
					right: '31px',
					bottom: '14px',
					width: '14px',
					height: '14px',
					borderRadius: '50%',
					background: '#b9c7c1',
					boxShadow: '0 0 0 1.5px #fff',
				} ),
				part( {
					right: '12px',
					bottom: '13px',
					width: '16px',
					height: '16px',
					borderRadius: '50%',
					background: c.accent,
				} ),
				part( {
					right: '16px',
					bottom: '20.1px',
					width: '8px',
					height: '1.8px',
					borderRadius: '1px',
					background: c.icon,
				} ),
				part( {
					right: '17px',
					bottom: '18.5px',
					width: '5px',
					height: '5px',
					borderTop: '1.8px solid ' + c.icon,
					borderRight: '1.8px solid ' + c.icon,
					borderRadius: '0 1px 0 0',
					transform: 'rotate(45deg)',
				} ),
			];
		case 'capsule':
			return [
				part( {
					left: fromMiddle( -38 ),
					bottom: '7px',
					width: '76px',
					height: '22px',
					borderRadius: '11px',
					background: '#141618',
					boxShadow: BUBBLE_THUMB_SHADOW,
				} ),
				part( {
					left: fromMiddle( -30 ),
					bottom: '16px',
					width: '26px',
					height: '4px',
					borderRadius: '2px',
					background: '#fff',
					opacity: 0.85,
				} ),
				part( {
					left: fromMiddle( 5 ),
					bottom: '10px',
					width: '30px',
					height: '16px',
					borderRadius: '8px',
					background: c.accent,
				} ),
				part( {
					left: fromMiddle( 11 ),
					bottom: '17px',
					width: '18px',
					height: '2px',
					borderRadius: '1px',
					background: c.icon,
				} ),
			];
		default:
			return [
				part( {
					right: '8px',
					bottom: '8px',
					width: '24px',
					height: '24px',
					borderRadius: '50%',
					background: c.accent,
					boxShadow: BUBBLE_THUMB_SHADOW,
				} ),
				...bag(
					{ right: '16px', bottom: '15px' },
					{ right: '18px', bottom: '21px' },
					c.icon
				),
				part( {
					right: '5px',
					bottom: '25px',
					width: '10px',
					height: '10px',
					borderRadius: '50%',
					background: c.badge,
					boxShadow: '0 0 0 1.5px #fff',
				} ),
			];
	}
}

/**
 * A floating cart style on a tiny page: where it sits and what it shows,
 * in the merchant's button colors.
 *
 * @param {Object} props
 * @param {string} props.id     Style id (a BUBBLE_STYLES value).
 * @param {string} props.accent Button color (bubbleColor).
 * @param {string} props.icon   Icon color (bubbleIconColor).
 * @param {string} props.badge  Count badge color (bubbleBadgeColor).
 */
export function BubbleThumb( { id, accent, icon, badge } ) {
	return (
		<span
			className="shaped-cart-layout-thumb"
			style={ { background: '#f7f8fa' } }
		>
			{ bubbleParts( id, { accent, icon, badge } ).map( ( style, i ) => (
				<span key={ i } style={ style } />
			) ) }
		</span>
	);
}
