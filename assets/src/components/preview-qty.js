/**
 * The preview's quantity control in every quantity style (qtyStyle), as
 * the design draws them. Bordered keeps the preview's 0.4 markup and
 * classes. Badge expand keeps its own open state and closes 4s after the
 * last click, like the storefront.
 */
import { useState, useEffect, useRef } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';

const cell = {
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	padding: 0,
	cursor: 'pointer',
	fontSize: '15px',
	lineHeight: 1,
	boxSizing: 'border-box',
};

/**
 * @param {Object}   props
 * @param {string}   props.style       Quantity style.
 * @param {number}   props.qty         Shown quantity.
 * @param {Function} props.bump        Change the quantity by a step (+1 / -1).
 * @param {Function} props.setQty      Set the quantity (the dropdown).
 * @param {Object}   props.s           Settings being edited.
 * @param {number}   props.lineW       Line width in px (2 on Neo-brutal).
 * @param {string}   props.radius      Cart corner radius.
 * @param {boolean}  props.dark        Midnight: the soft tint is a white overlay.
 * @param {string}   [props.className] Extra wrapper class (layout spacing).
 */
export default function PreviewQty( {
	style,
	qty,
	bump,
	setQty,
	s,
	lineW,
	radius,
	dark,
	className = '',
} ) {
	const [ open, setOpen ] = useState( false );
	const timer = useRef( null );

	// Badge expand closes 4s after the last interaction.
	const touch = () => {
		clearTimeout( timer.current );
		timer.current = setTimeout( () => setOpen( false ), 4000 );
	};
	useEffect( () => () => clearTimeout( timer.current ), [] );

	const fieldLine = lineW + 'px solid ' + s.cartFieldBorder;
	const decLabel = __( 'Decrease quantity', 'reno-cart' );
	const incLabel = __( 'Increase quantity', 'reno-cart' );
	const wrapClass = ( extra ) =>
		[ extra, className ].filter( Boolean ).join( ' ' );

	const stepper = ( wrap, btn, value, incStyle = btn ) => (
		<div className={ wrapClass() } style={ wrap }>
			<button
				type="button"
				style={ btn }
				aria-label={ decLabel }
				onClick={ () => {
					bump( -1 );
					touch();
				} }
			>
				−
			</button>
			<span style={ value }>{ qty }</span>
			<button
				type="button"
				style={ incStyle }
				aria-label={ incLabel }
				onClick={ () => {
					bump( 1 );
					touch();
				} }
			>
				+
			</button>
		</div>
	);

	const flex = { display: 'inline-flex', alignItems: 'center' };
	const number = {
		minWidth: '14px',
		textAlign: 'center',
		fontSize: '13px',
		fontWeight: 600,
	};

	switch ( style ) {
		case 'pill':
			return stepper(
				{
					...flex,
					height: '30px',
					padding: '0 3px',
					boxSizing: 'border-box',
					border: fieldLine,
					borderRadius: '999px',
				},
				{
					...cell,
					width: '26px',
					height: '24px',
					border: 'none',
					borderRadius: '999px',
					background: 'transparent',
					color: s.cartTextMuted,
				},
				{ ...number, minWidth: '26px' }
			);
		case 'round':
		case 'accent': {
			const btn = {
				...cell,
				width: '28px',
				height: '28px',
				border: fieldLine,
				borderRadius: 'round' === style ? '50%' : '7px',
				background: 'transparent',
				color: s.cartTextColor,
			};
			return stepper(
				{ ...flex, gap: '8px' },
				btn,
				number,
				'accent' === style
					? {
							...btn,
							border: 'none',
							background: s.cartBtnBg,
							color: s.cartBtnColor,
					  }
					: btn
			);
		}
		case 'square':
			return stepper(
				{ ...flex, gap: '4px' },
				{
					...cell,
					width: '28px',
					height: '28px',
					border: 'none',
					borderRadius: '5px',
					background: dark ? 'rgba(255,255,255,.06)' : '#f7f8f9',
					color: s.cartTextColor,
				},
				{
					...cell,
					width: '34px',
					height: '28px',
					border: fieldLine,
					borderRadius: '5px',
					fontSize: '13px',
					fontWeight: 600,
					cursor: 'default',
				}
			);
		case 'dropdown':
			return (
				<div className={ wrapClass() }>
					<select
						className="shaped-cart-pv-qty-select"
						aria-label={ __( 'Quantity', 'reno-cart' ) }
						value={ qty }
						onChange={ ( e ) =>
							setQty( parseInt( e.target.value, 10 ) )
						}
						style={ {
							height: '30px',
							border: fieldLine,
							borderRadius: radius,
							backgroundColor: s.cartBg,
							color: s.cartTextColor,
							colorScheme: dark ? 'dark' : 'light',
						} }
					>
						{ Array.from(
							{ length: Math.max( 10, qty ) },
							( _, i ) => i + 1
						).map( ( n ) => (
							<option key={ n } value={ n }>
								{
									/* translators: %d: a quantity, e.g. 2. */
									sprintf( __( 'Qty: %d', 'reno-cart' ), n )
								}
							</option>
						) ) }
					</select>
				</div>
			);
		case 'badge':
			if ( ! open ) {
				return (
					<div className={ wrapClass() }>
						<button
							type="button"
							aria-expanded="false"
							onClick={ () => {
								setOpen( true );
								touch();
							} }
							style={ {
								height: '28px',
								padding: '0 12px',
								border: 'none',
								borderRadius: '999px',
								background:
									'color-mix(in srgb, ' +
									s.cartBtnBg +
									' 12%, ' +
									s.cartBg +
									')',
								color: s.cartBtnBg,
								fontSize: '12.5px',
								fontWeight: 700,
								cursor: 'pointer',
							} }
						>
							<span className="screen-reader-text">
								{ __( 'Change quantity', 'reno-cart' ) }
							</span>{ ' ' }
							<span aria-hidden="true">×</span>
							{ qty }
						</button>
					</div>
				);
			}
			return stepper(
				{
					...flex,
					height: '28px',
					padding: '0 3px',
					boxSizing: 'border-box',
					borderRadius: '999px',
					background: s.cartBtnBg,
					color: s.cartBtnColor,
					animation: 'shaped-cart-pv-qty-in .18s ease-out',
				},
				{
					...cell,
					width: '24px',
					height: '22px',
					border: 'none',
					borderRadius: '999px',
					background: 'transparent',
					color: 'inherit',
				},
				{ ...number, minWidth: '24px', fontWeight: 700 }
			);
		default:
			// Bordered: the preview's 0.4 control.
			return (
				<div
					className={ wrapClass( 'shaped-cart-pv-item-qty' ) }
					style={ {
						borderColor: s.cartFieldBorder,
						borderWidth: lineW,
						borderRadius: radius,
					} }
				>
					<button
						type="button"
						style={ { color: s.cartTextMuted } }
						aria-label={ decLabel }
						onClick={ () => bump( -1 ) }
					>
						−
					</button>
					<span
						style={ {
							borderColor: s.cartFieldBorder,
							borderLeftWidth: lineW,
							borderRightWidth: lineW,
						} }
					>
						{ qty }
					</span>
					<button
						type="button"
						style={ { color: s.cartTextMuted } }
						aria-label={ incLabel }
						onClick={ () => bump( 1 ) }
					>
						+
					</button>
				</div>
			);
	}
}
