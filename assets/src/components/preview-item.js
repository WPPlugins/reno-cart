/**
 * One sample cart item in the drawer preview, for every item layout but
 * Classic (which DrawerPreview draws itself). Ported from the design's
 * preview templates; drawer.css lays out the storefront's own markup the
 * same way. Prices are the design's: the unit price, and the line total in
 * Equation.
 */
import { __, sprintf } from '@wordpress/i18n';
import PreviewQty from './preview-qty';
import { admin } from '../api';
import { trimWords } from '../utils';

/**
 * A sample item's picture: one of the design's product illustrations,
 * fitted inside the tile's padding. Decorative, since the name is beside it.
 *
 * @param {Object} props
 * @param {string} props.file File name under assets/images/preview/.
 */
export function SampleImage( { file } ) {
	return (
		<img
			className="shaped-cart-pv-thumb-img"
			src={ ( admin.pluginUrl || '' ) + 'assets/images/preview/' + file }
			alt=""
		/>
	);
}

/**
 * A sample item's variation as one row per attribute, as the storefront
 * prints it: "Color: Charcoal / Size: M" gives Color / Charcoal and
 * Size / M.
 *
 * @param {string} variation Sample variation text.
 * @return {Array<{key: string, value: string}>} The rows.
 */
export function variationRows( variation ) {
	return String( variation || '' )
		.split( ' / ' )
		.map( ( part ) => {
			const at = part.indexOf( ':' );
			return {
				key: part.slice( 0, at ).trim(),
				value: part.slice( at + 1 ).trim(),
			};
		} )
		.filter( ( row ) => row.key && row.value );
}

/**
 * The remove ×.
 *
 * @param {Object} props
 * @param {number} props.size   Width and height of the mark, px.
 * @param {number} props.stroke Line width, in the 10-unit view box.
 */
function XMark( { size = 9, stroke = 1.5 } ) {
	return (
		<svg
			width={ size }
			height={ size }
			viewBox="0 0 10 10"
			fill="none"
			stroke="currentColor"
			strokeWidth={ stroke }
			strokeLinecap="round"
			aria-hidden="true"
		>
			<path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" />
		</svg>
	);
}

/**
 * The Side remove layout's trash icon.
 */
function TrashIcon() {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
		</svg>
	);
}

/**
 * @param {Object}   props
 * @param {string}   props.layout          Item layout id (not classic).
 * @param {Object}   props.it              Sample item.
 * @param {number}   props.index           Position in the list.
 * @param {number}   props.count           Number of items in the list.
 * @param {Object}   props.s               Settings being edited.
 * @param {Object}   props.look            Shared drawing values from DrawerPreview.
 * @param {number}   props.qty             The item's quantity.
 * @param {Function} props.money           Formats a sample amount.
 * @param {Function} props.bump            Changes the quantity by a step.
 * @param {Function} props.setQty          Set the quantity (the dropdown).
 * @param {Function} props.remove          Removes the item.
 * @param {boolean}  props.detOpen         Whether its collapsed details are open.
 * @param {Function} props.toggleDet       Opens or closes them.
 * @param {boolean}  props.editOpen        Whether its Edit panel is open.
 * @param {Function} props.toggleEdit      Opens or closes it.
 * @param {?Object}  props.variationSwitch The Edit panel's Color and Size selects (DrawerPreview's switchFor()), or null.
 */
export default function PreviewItem( {
	layout,
	it,
	index,
	count,
	s,
	look,
	qty,
	money,
	bump,
	setQty,
	remove,
	detOpen,
	toggleDet,
	editOpen,
	toggleEdit,
	variationSwitch,
} ) {
	const { neo, line, lineW, hardShadow, radius, rad, radUnit, dark } = look;
	const last = index === count - 1;
	const thumb = Math.max(
		32,
		Math.min( 140, parseInt( s.prodImgSize, 10 ) || 56 )
	);
	const thumbR = Math.min( rad, 10 ) + radUnit;
	const cardR = Math.min( rad, 14 ) + radUnit;
	const showQty = false !== s.prodShowQty;

	const name = trimWords( it.name, s.prodNameWords );
	const variationOn = !! s.prodShowVariation && !! it.variation;
	const itemDataOn = !! s.prodShowItemData && it.itemData.length > 0;
	const metaOn = variationOn || itemDataOn;
	const collapse = !! s.prodCollapseDetails;
	const metaShown = metaOn && ( ! collapse || detOpen );
	const regularOn = !! s.showRegular && !! it.reg;
	const saveOn = !! s.prodSavings && it.disc;
	const stockOn =
		!! s.prodLowStock &&
		null !== it.stock &&
		it.stock <= ( Number( s.stockThreshold ) || 0 );
	const saveText = String( s.savingsText || '' )
		.replace( '{saving_percentage}', it.pct )
		.replace( '{saving_amount}', money( it.reg - it.unit ) );
	const stockText = String( s.stockText || '' ).replace(
		'{qty}',
		String( it.stock )
	);

	// Rows: a card in Neo-brutal, else a divided row (Card and Equation are
	// cards in every style).
	const neoCard = {
		padding: '12px',
		margin:
			( 0 === index ? '8px' : '0' ) + ' 0 ' + ( last ? '8px' : '10px' ),
		background: s.cartItemBg,
		border: line,
		borderRadius: cardR,
		boxShadow: hardShadow,
	};
	const plainRow = ( padding ) =>
		neo
			? neoCard
			: {
					padding,
					borderBottom: last ? 'none' : line,
			  };
	const card = ( shadow ) => ( {
		padding: '12px',
		marginBottom: last ? 0 : '10px',
		background: neo ? s.cartItemBg : s.cartBg,
		border: neo ? line : '1px solid ' + s.cartBorder,
		borderRadius: neo ? cardR : '12px',
		boxShadow: neo ? hardShadow : shadow,
	} );

	const tile = ( variant ) => {
		const base = {
			width: thumb + 'px',
			height: thumb + 'px',
			padding: '6px',
			borderRadius: neo ? thumbR : '8px',
			border: neo ? line : 'none',
			background: '#eef1f5',
		};
		if ( 'eq' === variant ) {
			return {
				...base,
				background: '#ffffff',
				border: neo ? line : '1px solid ' + s.cartFieldBorder,
			};
		}
		if ( 'ed' === variant ) {
			return { ...base, padding: '10px', borderRadius: neo ? thumbR : 0 };
		}
		if ( 'lg' === variant ) {
			return {
				width: '100%',
				height: 'auto',
				aspectRatio: '1 / 1',
				padding: '12px',
				borderRadius: neo ? cardR : '10px',
				border: neo ? line : 'none',
				boxShadow: neo ? hardShadow : 'none',
				background: '#eef1f5',
			};
		}
		return base;
	};

	const renderThumb = ( variant ) => (
		<div className="shaped-cart-pv-ly-thumb" style={ tile( variant ) }>
			<SampleImage file={ it.img } />
		</div>
	);

	const renderName = ( variant ) => (
		<span
			className={
				'shaped-cart-pv-ly-name' + ( variant ? ' is-' + variant : '' )
			}
			title={ name !== it.name ? it.name : undefined }
			style={ { color: s.cartTextColor } }
		>
			{ name }
		</span>
	);

	const renderDetails = () => (
		<>
			{ metaOn && collapse && (
				<button
					type="button"
					className="shaped-cart-pv-ly-toggle"
					aria-expanded={ detOpen }
					onClick={ toggleDet }
					style={ { color: s.cartTextMuted } }
				>
					{ detOpen
						? __( 'Hide details', 'reno-cart' )
						: __( 'Details', 'reno-cart' ) }
					<span aria-hidden="true">
						{ detOpen ? ' \u25b4' : ' \u25be' }
					</span>
				</button>
			) }
			{ metaShown && (
				<div className="shaped-cart-pv-ly-meta">
					{ variationOn &&
						variationRows( it.variation ).map( ( d ) => (
							<div
								key={ d.key }
								className="shaped-cart-pv-item-data-row"
								style={ { color: s.cartTextMuted } }
							>
								<span style={ { color: s.cartTextColor } }>
									{ d.key }:
								</span>{ ' ' }
								{ d.value }
							</div>
						) ) }
					{ itemDataOn &&
						it.itemData.map( ( d ) => (
							<div
								key={ d.key }
								className="shaped-cart-pv-item-data-row"
								style={ { color: s.cartTextMuted } }
							>
								<span style={ { color: s.cartTextColor } }>
									{ d.key }:
								</span>{ ' ' }
								{ d.value }
							</div>
						) ) }
				</div>
			) }
		</>
	);

	const renderStock = () =>
		stockOn && (
			<div
				className="shaped-cart-pv-item-stock"
				style={ { background: s.stockBg, color: s.stockColor } }
			>
				{ stockText }
			</div>
		);

	const renderQty = () => (
		<PreviewQty
			style={ s.qtyStyle || 'bordered' }
			qty={ qty }
			bump={ bump }
			setQty={ setQty }
			s={ s }
			lineW={ lineW }
			radius={ radius }
			dark={ dark }
			className="shaped-cart-pv-ly-qty"
		/>
	);

	const renderPrice = ( align = 'end', inline = false ) => (
		<div
			className={
				'shaped-cart-pv-ly-price is-' +
				align +
				( inline ? ' is-inline' : '' )
			}
		>
			<div className="shaped-cart-pv-ly-price-row">
				{ regularOn && (
					<span
						className="shaped-cart-pv-item-regular"
						style={ { color: s.regularColor } }
					>
						{ money( it.reg ) }
					</span>
				) }
				<span className="shaped-cart-pv-item-current">
					{ money( it.unit ) }
				</span>
			</div>
			{ saveOn && (
				<span
					className="shaped-cart-pv-ly-save"
					style={ { color: s.cartSaveColor } }
				>
					{ saveText }
				</span>
			) }
		</div>
	);

	const removeLabel = __( 'Remove item', 'reno-cart' );

	if ( 'cards' === layout ) {
		return (
			<div
				className="shaped-cart-pv-ly is-cards"
				style={ card( '0 1px 3px rgba(16,24,40,.05)' ) }
			>
				{ renderThumb() }
				<div
					className="shaped-cart-pv-ly-body"
					style={ { paddingRight: '20px' } }
				>
					{ renderName() }
					{ renderDetails() }
					{ renderStock() }
					<div className="shaped-cart-pv-ly-foot is-between">
						{ showQty && renderQty() }
						{ renderPrice() }
					</div>
				</div>
				<button
					type="button"
					className="shaped-cart-pv-ly-x is-card"
					aria-label={ removeLabel }
					onClick={ remove }
					style={ { color: s.cartTextMuted } }
				>
					<XMark size={ 10 } />
				</button>
			</div>
		);
	}

	if ( 'large' === layout ) {
		return (
			<div className="shaped-cart-pv-ly is-large">
				<div className="shaped-cart-pv-ly-media">
					{ renderThumb( 'lg' ) }
					<button
						type="button"
						className="shaped-cart-pv-ly-x is-large"
						aria-label={ removeLabel }
						onClick={ remove }
					>
						<XMark />
					</button>
				</div>
				{ renderName() }
				{ renderDetails() }
				{ renderStock() }
				<div className="shaped-cart-pv-ly-foot is-wrap">
					{ showQty && renderQty() }
					{ renderPrice() }
				</div>
			</div>
		);
	}

	if ( 'equation' === layout ) {
		return (
			<div
				className="shaped-cart-pv-ly is-equation"
				style={ card( '0 1px 4px rgba(16,24,40,.06)' ) }
			>
				{ renderThumb( 'eq' ) }
				<div className="shaped-cart-pv-ly-body">
					{ renderName( 'one' ) }
					{ renderDetails() }
					{ renderStock() }
					<div className="shaped-cart-pv-ly-foot is-equation">
						{ showQty && renderQty() }
						<span style={ { color: s.cartTextMuted } }>
							{ ( showQty ? '' : qty + ' ' ) +
								'× ' +
								money( it.unit ) +
								' =' }
						</span>
						{ regularOn && (
							<span
								className="shaped-cart-pv-item-regular"
								style={ { color: s.regularColor } }
							>
								{ money( it.reg * qty ) }
							</span>
						) }
						<span className="shaped-cart-pv-item-current">
							{ money( it.unit * qty ) }
						</span>
						{ saveOn && (
							<span
								className="shaped-cart-pv-ly-save is-line"
								style={ { color: s.cartSaveColor } }
							>
								{ saveText }
							</span>
						) }
					</div>
				</div>
				<button
					type="button"
					className="shaped-cart-pv-ly-side-x is-round"
					aria-label={ removeLabel }
					onClick={ remove }
					style={ { color: s.cartTextColor } }
				>
					<XMark size={ 16 } stroke={ 1.4 } />
				</button>
			</div>
		);
	}

	if ( 'qtybadge' === layout ) {
		// Edit shows when there is something to edit: the quantity, or the
		// options of a variable sample.
		const sw = variationSwitch;
		const editOn = showQty || !! sw;
		const doneOff = !! sw && ( sw.out || sw.busy );
		const renderSelect = ( id, label, value, options, onChange ) => (
			<>
				<label
					htmlFor={ id }
					style={ { fontSize: '12.5px', color: s.cartTextMuted } }
				>
					{ label }
				</label>
				<select
					id={ id }
					className="shaped-cart-pv-ly-select"
					value={ value }
					disabled={ sw.busy }
					onChange={ ( e ) => onChange( e.target.value ) }
					style={ {
						border: lineW + 'px solid ' + s.cartFieldBorder,
						borderRadius: radius,
						backgroundColor: s.cartBg,
						color: s.cartTextColor,
						colorScheme: dark ? 'dark' : 'light',
					} }
				>
					{ options.map( ( o ) => (
						<option
							key={ o.value }
							value={ o.value }
							disabled={ o.off }
						>
							{ o.value }
						</option>
					) ) }
				</select>
			</>
		);
		const msgStyle = { background: s.stockBg, color: s.stockColor };
		return (
			<div
				className="shaped-cart-pv-ly is-row is-qtybadge"
				style={ plainRow( '16px 0' ) }
			>
				<div className="shaped-cart-pv-ly-media">
					{ renderThumb() }
					<span
						className="shaped-cart-pv-ly-badge"
						style={ { boxShadow: '0 0 0 2px ' + s.cartBg } }
					>
						{ qty }
					</span>
				</div>
				<div className="shaped-cart-pv-ly-body">
					{ renderName() }
					{ renderDetails() }
					{ renderStock() }
					<div className="shaped-cart-pv-ly-links">
						{ editOn && (
							<>
								<button
									type="button"
									aria-expanded={ editOpen }
									onClick={ toggleEdit }
									style={ { color: s.cartBtnBg } }
								>
									{ editOpen
										? __( 'Close', 'reno-cart' )
										: __( 'Edit', 'reno-cart' ) }
								</button>
								<span
									aria-hidden="true"
									style={ { color: s.cartTextMuted } }
								>
									·
								</span>
							</>
						) }
						<button
							type="button"
							onClick={ remove }
							style={ { color: s.cartBtnBg } }
						>
							{ __( 'Remove', 'reno-cart' ) }
						</button>
					</div>
				</div>
				{ renderPrice() }
				{ /* Under the name and the price columns, as on the storefront. */ }
				{ editOn && editOpen && (
					<div
						className="shaped-cart-pv-ly-edit"
						style={ {
							background: dark
								? 'rgba(255,255,255,.06)'
								: '#f7f8f9',
						} }
					>
						{ showQty && (
							<>
								<span style={ { color: s.cartTextMuted } }>
									{ __( 'Quantity', 'reno-cart' ) }
								</span>
								{ renderQty() }
							</>
						) }
						{ sw && (
							<>
								{ renderSelect(
									'shaped-cart-pv-color-' + it.id,
									__( 'Color', 'reno-cart' ),
									sw.color,
									sw.colors,
									sw.setColor
								) }
								{ renderSelect(
									'shaped-cart-pv-size-' + it.id,
									__( 'Size', 'reno-cart' ),
									sw.size,
									sw.sizes,
									sw.setSize
								) }
							</>
						) }
						{ sw && ( sw.moved || sw.out ) && (
							<p
								role="status"
								className="shaped-cart-pv-ly-edit-msg"
								style={ msgStyle }
							>
								{ [
									sw.moved &&
										sprintf(
											/* translators: 1: attribute name, e.g. Size. 2: the value it changed to, e.g. M. */
											__(
												'%1$s changed to %2$s.',
												'reno-cart'
											),
											'size' === sw.moved
												? __( 'Size', 'reno-cart' )
												: __( 'Color', 'reno-cart' ),
											'size' === sw.moved
												? sw.size
												: sw.color
										),
									sw.out &&
										__(
											'This option is out of stock.',
											'reno-cart'
										),
								]
									.filter( Boolean )
									.join( ' ' ) }
							</p>
						) }
						{ sw && sw.error && (
							<p
								role="alert"
								className="shaped-cart-pv-ly-edit-msg"
								style={ msgStyle }
							>
								{ __(
									"Couldn't update this item. Please try again.",
									'reno-cart'
								) }
							</p>
						) }
						<button
							type="button"
							className="shaped-cart-pv-ly-done"
							aria-disabled={ doneOff || undefined }
							aria-busy={ ( sw && sw.busy ) || undefined }
							onClick={ sw ? sw.done : toggleEdit }
							style={ {
								background: s.cartBtnBg,
								color: s.cartBtnColor,
								borderRadius: radius,
								cursor: doneOff ? 'default' : undefined,
								opacity: ( () => {
									if ( sw && sw.out ) {
										return 0.45;
									}
									return sw && sw.busy ? 0.7 : undefined;
								} )(),
							} }
						>
							{ sw && sw.busy
								? __( 'Updating…', 'reno-cart' )
								: __( 'Done', 'reno-cart' ) }
						</button>
					</div>
				) }
			</div>
		);
	}

	if ( 'side' === layout ) {
		return (
			<div
				className="shaped-cart-pv-ly is-row is-center"
				style={ plainRow( '14px 0' ) }
			>
				{ renderThumb() }
				<div className="shaped-cart-pv-ly-body">
					{ renderName() }
					{ renderDetails() }
					{ renderStock() }
					<div className="shaped-cart-pv-ly-foot is-side">
						{ showQty && renderQty() }
						{ renderPrice( 'start', true ) }
					</div>
				</div>
				<button
					type="button"
					className="shaped-cart-pv-ly-side-x is-square"
					aria-label={ removeLabel }
					onClick={ remove }
				>
					<TrashIcon />
				</button>
			</div>
		);
	}

	// Editorial.
	return (
		<div
			className="shaped-cart-pv-ly is-row is-editorial"
			style={ plainRow( '16px 0' ) }
		>
			{ renderThumb( 'ed' ) }
			<div className="shaped-cart-pv-ly-body">
				{ renderName( 'ed' ) }
				{ renderDetails() }
				{ renderPrice( 'start' ) }
				{ renderStock() }
				<div className="shaped-cart-pv-ly-foot is-editorial">
					{ showQty && renderQty() }
					<button
						type="button"
						className="shaped-cart-pv-ly-text-remove"
						onClick={ remove }
						style={ { color: s.cartTextColor } }
					>
						{ __( 'Remove', 'reno-cart' ) }
					</button>
				</div>
			</div>
		</div>
	);
}
