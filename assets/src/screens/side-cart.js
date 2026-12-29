/**
 * "Side Cart" screen: the Drawer settings and the Triggers (floating
 * bubble + menu cart) settings, as two sub-tabs.
 */
import { useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import {
	Row,
	Toggle,
	Text,
	NumberField,
	ResponsiveNumberField,
	PairField,
	Select,
	RadioGroup,
	Color,
	MultiSelect,
	IconPicker,
	CodeRow,
	SectionHead,
	Card,
	CardTabs,
	ChoiceCards,
} from '../components/fields';
import { StyleThumb, LayoutThumb, QtyThumb, BubbleThumb } from '../components/thumbs';
import { applyCartStyle, cartStyleDiffers, colorDefaults, applyLayout, LAYOUTS, QTY_STYLES, BUBBLE_STYLES, bubbleStyleDefaults } from '../data';
import { parseDimension } from '../utils';

function DrawerCard( { values: v, colors, set, setMany, icons, notify } ) {
	const [ tab, setTab ] = useState( 'general' );
	const opening = 'modal' === v.cartOpen ? 'modal' : 'side-' + v.cartSide;
	const styleNames = {
		classic: __( 'Classic', 'reno-cart' ),
		midnight: __( 'Midnight', 'reno-cart' ),
		neo: __( 'Neo-brutal', 'reno-cart' ),
	};
	const cartStyle = styleNames[ v.cartStyle ] ? v.cartStyle : 'classic';
	const isNeo = 'neo' === cartStyle;
	const layoutNames = {
		classic: __( 'Classic', 'reno-cart' ),
		cards: __( 'Card', 'reno-cart' ),
		large: __( 'Large image', 'reno-cart' ),
		equation: __( 'Equation', 'reno-cart' ),
		qtybadge: __( 'Qty badge', 'reno-cart' ),
		side: __( 'Side remove', 'reno-cart' ),
		editorial: __( 'Editorial', 'reno-cart' ),
	};
	const layout = layoutNames[ v.prodLayout ] ? v.prodLayout : 'classic';
	const qtyNames = {
		bordered: __( 'Bordered', 'reno-cart' ),
		pill: __( 'Pill', 'reno-cart' ),
		round: __( 'Round buttons', 'reno-cart' ),
		accent: __( 'Accent plus', 'reno-cart' ),
		dropdown: __( 'Dropdown', 'reno-cart' ),
		square: __( 'Square buttons', 'reno-cart' ),
		badge: __( 'Badge expand', 'reno-cart' ),
	};
	const qtyStyle = qtyNames[ v.qtyStyle ] ? v.qtyStyle : 'bordered';
	const hasSecondary = !! v.continueShopping || !! v.viewCartLink;

	function pickStyle( id ) {
		setMany( applyCartStyle( id ) );
		notify(
			/* translators: %s: cart style name, e.g. Midnight. */
			sprintf( __( '%s style applied · colors updated', 'reno-cart' ), styleNames[ id ] )
		);
	}

	function resetStyle() {
		setMany( applyCartStyle( cartStyle, { colorsOnly: true } ) );
		notify(
			/* translators: %s: cart style name, e.g. Midnight. */
			sprintf( __( '%s colors restored', 'reno-cart' ), styleNames[ cartStyle ] )
		);
	}

	function pickLayout( id ) {
		if ( id === layout ) {
			return;
		}
		setMany( applyLayout( id ) );
		notify(
			/* translators: %s: item layout name, e.g. Editorial. */
			sprintf( __( '%s layout applied', 'reno-cart' ), layoutNames[ id ] )
		);
	}

	function pickQtyStyle( id ) {
		if ( id === qtyStyle ) {
			return;
		}
		set( 'qtyStyle', id );
		notify(
			/* translators: %s: quantity style name, e.g. Pill. */
			sprintf( __( '%s quantity style applied', 'reno-cart' ), qtyNames[ id ] )
		);
	}

	function setOpening( val ) {
		if ( 'modal' === val ) {
			set( 'cartOpen', 'modal' );
		} else {
			set( 'cartOpen', 'side' );
			set( 'cartSide', val.split( '-' )[ 1 ] );
		}
	}

	return (
		<Card>
			<CardTabs tab={ tab } setTab={ setTab } />

			{ 'general' === tab && (
				<div className="shaped-cart-card__rows">
					<SectionHead title={ __( 'Cart Style', 'reno-cart' ) } />
					<ChoiceCards
						label={ __( 'Cart style', 'reno-cart' ) }
						value={ cartStyle }
						onChange={ pickStyle }
						options={ Object.keys( styleNames ).map( ( id ) => ( {
							value: id,
							label: styleNames[ id ],
							thumb: <StyleThumb id={ id } />,
						} ) ) }
					/>
					{ cartStyleDiffers( v ) && (
						<p className="shaped-cart-choices-note">
							{ __( 'Some colors differ from this style.', 'reno-cart' ) }{ ' ' }
							<button type="button" onClick={ resetStyle }>
								{ __( 'Reset to style colors', 'reno-cart' ) }
							</button>
						</p>
					) }

					<SectionHead title={ __( 'Basic Settings', 'reno-cart' ) } />
					<Select
						label={ __( 'Opening', 'reno-cart' ) }
						value={ opening }
						onChange={ setOpening }
						options={ [
							{ value: 'side-right', label: __( 'Slide in from the right', 'reno-cart' ) },
							{ value: 'side-left', label: __( 'Slide in from the left', 'reno-cart' ) },
							{ value: 'modal', label: __( 'Centre modal', 'reno-cart' ) },
						] }
					/>
					<Text label={ __( 'Cart Heading', 'reno-cart' ) } value={ v.hdrTitle } onChange={ ( val ) => set( 'hdrTitle', val ) } />
					<Toggle label={ __( 'Show Item Count in Heading', 'reno-cart' ) } checked={ v.hdrShowCount } onChange={ ( val ) => set( 'hdrShowCount', val ) } />
					<Toggle label={ __( 'Show Cart Icon in Heading', 'reno-cart' ) } checked={ v.hdrShowIcon } onChange={ ( val ) => set( 'hdrShowIcon', val ) } />
					{ v.hdrShowIcon && (
						<IconPicker
							label={ __( 'Heading Icon', 'reno-cart' ) }
							value={ v.hdrIconKey }
							onChange={ ( val ) => set( 'hdrIconKey', val ) }
							icons={ icons }
							allowNone
						/>
					) }
					<Toggle
						label={ __( 'Auto-open on Add', 'reno-cart' ) }
						help={ __( 'The cart slides open every time a shopper adds a product.', 'reno-cart' ) }
						checked={ v.autoOpen }
						onChange={ ( val ) => set( 'autoOpen', val ) }
					/>

					<SectionHead title={ __( 'Item Layout', 'reno-cart' ) } />
					<ChoiceCards
						label={ __( 'Item layout', 'reno-cart' ) }
						value={ layout }
						onChange={ pickLayout }
						options={ LAYOUTS.map( ( id ) => ( {
							value: id,
							label: layoutNames[ id ],
							thumb: <LayoutThumb id={ id } accent={ v.cartBtnBg } />,
						} ) ) }
					/>

					<SectionHead title={ __( 'Cart Items', 'reno-cart' ) } />
					<NumberField
						label={ __( 'Product Name Word Limit', 'reno-cart' ) }
						help={ __( 'Shortens long product names and adds "…". Set to 0 to show the full name.', 'reno-cart' ) }
						unit={ __( 'words', 'reno-cart' ) }
						min={ 0 }
						max={ 50 }
						value={ v.prodNameWords }
						onChange={ ( val ) => set( 'prodNameWords', val ) }
					/>
					<Toggle label={ __( 'Show Variation Attributes', 'reno-cart' ) } checked={ v.prodShowVariation } onChange={ ( val ) => set( 'prodShowVariation', val ) } />
					<Toggle
						label={ __( 'Show Regular Price', 'reno-cart' ) }
						help={ __( 'Shows the original price crossed out beside the sale price.', 'reno-cart' ) }
						checked={ v.showRegular }
						onChange={ ( val ) => set( 'showRegular', val ) }
					/>
					<Toggle label={ __( 'Show Savings', 'reno-cart' ) } checked={ v.prodSavings } onChange={ ( val ) => set( 'prodSavings', val ) } />
					{ v.prodSavings && (
						<Text
							label={ __( 'Savings Text', 'reno-cart' ) }
							desc={ __( 'Use {saving_percentage} or {saving_amount}.', 'reno-cart' ) }
							value={ v.savingsText }
							onChange={ ( val ) => set( 'savingsText', val ) }
						/>
					) }
					<Toggle
						label={ __( 'Show Custom Details', 'reno-cart' ) }
						help={ __( 'Displays extra details under each product name in the cart.', 'reno-cart' ) }
						checked={ v.prodShowItemData }
						onChange={ ( val ) => set( 'prodShowItemData', val ) }
					/>
					{ ( v.prodShowVariation || v.prodShowItemData ) && (
						<Toggle
							label={ __( 'Collapse Item Details', 'reno-cart' ) }
							help={ __( 'Hides variation and custom details behind a "Details" link on each item.', 'reno-cart' ) }
							checked={ v.prodCollapseDetails }
							onChange={ ( val ) => set( 'prodCollapseDetails', val ) }
						/>
					) }
					<Toggle
						label={ __( 'Show Quantity Selector', 'reno-cart' ) }
						help={ __( 'Turn off if you sell one-of-a-kind items. Products set to "Sold individually" never show it.', 'reno-cart' ) }
						checked={ v.prodShowQty }
						onChange={ ( val ) => set( 'prodShowQty', val ) }
					/>
					<Toggle
						label={ __( 'Show Low Stock Badge', 'reno-cart' ) }
						help={ __( 'Adds a badge to items running low, for products that track stock.', 'reno-cart' ) }
						checked={ v.prodLowStock }
						onChange={ ( val ) => set( 'prodLowStock', val ) }
					/>
					{ v.prodLowStock && (
						<>
							<NumberField
								label={ __( 'Show Badge At or Below', 'reno-cart' ) }
								help={ __( 'The badge appears once stock drops to this number.', 'reno-cart' ) }
								value={ v.stockThreshold }
								min={ 1 }
								max={ 1000 }
								onChange={ ( val ) => set( 'stockThreshold', val ) }
							/>
							<Text
								label={ __( 'Badge Text', 'reno-cart' ) }
								desc={ __( 'Use {qty} for the remaining stock.', 'reno-cart' ) }
								value={ v.stockText }
								onChange={ ( val ) => set( 'stockText', val ) }
							/>
						</>
					) }

					<SectionHead title={ __( 'Coupon Field', 'reno-cart' ) } />
					<Toggle label={ __( 'Coupon Field', 'reno-cart' ) } checked={ v.couponEnable } onChange={ ( val ) => set( 'couponEnable', val ) } />
					{ v.couponEnable && (
						<>
							<RadioGroup
								label={ __( 'Default State', 'reno-cart' ) }
								name="couponState"
								value={ v.couponState }
								onChange={ ( val ) => set( 'couponState', val ) }
								options={ [
									{ value: 'collapsed', label: __( 'Collapsed', 'reno-cart' ) },
									{ value: 'expanded', label: __( 'Expanded', 'reno-cart' ) },
								] }
							/>
							<Text label={ __( 'Coupon Heading', 'reno-cart' ) } value={ v.couponLabel } onChange={ ( val ) => set( 'couponLabel', val ) } />
							<Text label={ __( 'Coupon Field Placeholder', 'reno-cart' ) } value={ v.couponPlaceholder } onChange={ ( val ) => set( 'couponPlaceholder', val ) } />
							<Text label={ __( 'Coupon Button Label', 'reno-cart' ) } value={ v.couponButton } onChange={ ( val ) => set( 'couponButton', val ) } />
						</>
					) }

					<SectionHead title={ __( 'Cart Summary', 'reno-cart' ) } />
					<Toggle label={ __( 'Show Subtotal', 'reno-cart' ) } checked={ v.showSubtotal } onChange={ ( val ) => set( 'showSubtotal', val ) } />
					{ v.showSubtotal && (
						<Text label={ __( 'Subtotal Label', 'reno-cart' ) } value={ v.subtotalLabel } onChange={ ( val ) => set( 'subtotalLabel', val ) } />
					) }
					<Toggle
						label={ __( 'Shipping Fee', 'reno-cart' ) }
						help={ __( 'Shows the calculated shipping cost, or "Free!" — only appears once shipping applies to the cart.', 'reno-cart' ) }
						checked={ v.showShipping }
						onChange={ ( val ) => set( 'showShipping', val ) }
					/>
					{ v.showShipping && (
						<Text label={ __( 'Shipping Label', 'reno-cart' ) } value={ v.shippingLabel } onChange={ ( val ) => set( 'shippingLabel', val ) } />
					) }
					<Toggle
						label={ __( 'Show Total', 'reno-cart' ) }
						help={ __( 'The cart’s grand total, after any applied discount.', 'reno-cart' ) }
						checked={ v.showTotal }
						onChange={ ( val ) => set( 'showTotal', val ) }
					/>
					{ v.showTotal && (
						<>
							<Text label={ __( 'Total Label', 'reno-cart' ) } value={ v.totalLabel } onChange={ ( val ) => set( 'totalLabel', val ) } />
							<RadioGroup
								label={ __( 'Display total as', 'reno-cart' ) }
								name="totalStyle"
								value={ v.totalStyle }
								onChange={ ( val ) => set( 'totalStyle', val ) }
								options={ [
									{ value: 'priceOnly', label: __( 'Price only', 'reno-cart' ) },
									{ value: 'regularSale', label: __( 'Price with Savings', 'reno-cart' ) },
								] }
							/>
							{ 'regularSale' === v.totalStyle && (
								<Text
									label={ __( 'Savings Label', 'reno-cart' ) }
									desc={ __( 'Use {saving_amount} where the amount goes.', 'reno-cart' ) }
									value={ v.savingsLabel }
									onChange={ ( val ) => set( 'savingsLabel', val ) }
								/>
							) }
						</>
					) }
					<Text
						label={ __( 'Summary Note', 'reno-cart' ) }
						help={ __( 'The drawer has no address, so it cannot show a real shipping cost — this note explains why.', 'reno-cart' ) }
						value={ v.sumNote }
						onChange={ ( val ) => set( 'sumNote', val ) }
					/>

					<SectionHead title={ __( 'Checkout Section', 'reno-cart' ) } />
					<Text label={ __( 'Checkout Button Label', 'reno-cart' ) } value={ v.checkoutLabel } onChange={ ( val ) => set( 'checkoutLabel', val ) } />
					<Toggle
						label={ __( 'Show Cart Total on Button', 'reno-cart' ) }
						help={ __( 'Adds the cart total to the checkout button label.', 'reno-cart' ) }
						checked={ v.checkoutTotal }
						onChange={ ( val ) => set( 'checkoutTotal', val ) }
					/>
					<Toggle label={ __( 'Continue Shopping Button', 'reno-cart' ) } checked={ v.continueShopping } onChange={ ( val ) => set( 'continueShopping', val ) } />
					{ v.continueShopping && (
						<>
							<Text label={ __( 'Continue Shopping Label', 'reno-cart' ) } value={ v.continueLabel } onChange={ ( val ) => set( 'continueLabel', val ) } />
							<RadioGroup
								label={ __( 'Behavior', 'reno-cart' ) }
								name="continueBehaviour"
								value={ v.continueBehaviour }
								onChange={ ( val ) => set( 'continueBehaviour', val ) }
								options={ [
									{ value: 'close', label: __( 'Close drawer', 'reno-cart' ) },
									{ value: 'shop', label: __( 'Shop page', 'reno-cart' ) },
									{ value: 'url', label: __( 'Custom URL', 'reno-cart' ) },
								] }
							/>
							{ 'url' === v.continueBehaviour && (
								<Text
									label={ __( 'Custom URL', 'reno-cart' ) }
									help={ __( 'The page this button opens.', 'reno-cart' ) }
									type="url"
									value={ v.continueUrl }
									onChange={ ( val ) => set( 'continueUrl', val ) }
								/>
							) }
						</>
					) }
					<Toggle label={ __( 'View Cart Button', 'reno-cart' ) } checked={ v.viewCartLink } onChange={ ( val ) => set( 'viewCartLink', val ) } />
					{ v.viewCartLink && (
						<Text label={ __( 'View Cart Label', 'reno-cart' ) } value={ v.viewCartLabel } onChange={ ( val ) => set( 'viewCartLabel', val ) } />
					) }

					<SectionHead title={ __( 'Empty State', 'reno-cart' ) } />
					<Text label={ __( 'Heading', 'reno-cart' ) } value={ v.emptyHeading } onChange={ ( val ) => set( 'emptyHeading', val ) } />
					<Text label={ __( 'Message', 'reno-cart' ) } value={ v.emptyMessage } onChange={ ( val ) => set( 'emptyMessage', val ) } />
					<Text label={ __( 'Button Label', 'reno-cart' ) } value={ v.emptyButton } onChange={ ( val ) => set( 'emptyButton', val ) } />
				</div>
			) }

			{ 'style' === tab && (
				<div className="shaped-cart-card__rows">
					<SectionHead title={ __( 'Layout', 'reno-cart' ) } />
					<ResponsiveNumberField
						label={ __( 'Cart Width', 'reno-cart' ) }
						keys={ { desktop: 'cartWidth', tablet: 'cartWidthTablet', mobile: 'cartWidthMobile' } }
						values={ v }
						set={ set }
						units={ [ 'px', '%' ] }
						min={ 240 }
						max={ 720 }
					/>
					<NumberField
						label={ __( 'Corner Radius', 'reno-cart' ) }
						units={ [ 'px', '%', 'em', 'rem' ] }
						min={ 0 }
						max={ 40 }
						value={ v.cartBtnRadius }
						onChange={ ( val ) => set( 'cartBtnRadius', val ) }
					/>
					{ 'large' !== layout && (
						<NumberField
							label={ __( 'Product Image Size', 'reno-cart' ) }
							help={ __( 'Width and height of product images in the cart.', 'reno-cart' ) }
							unit="px"
							min={ 32 }
							max={ 140 }
							value={ v.prodImgSize }
							onChange={ ( val ) => set( 'prodImgSize', val ) }
						/>
					) }

					{ /* Hidden while there's no quantity selector to style; the stored style is kept. */ }
					{ false !== v.prodShowQty && (
						<>
							<SectionHead title={ __( 'Quantity Style', 'reno-cart' ) } />
							<ChoiceCards
								label={ __( 'Quantity style', 'reno-cart' ) }
								value={ qtyStyle }
								onChange={ pickQtyStyle }
								options={ QTY_STYLES.map( ( id ) => ( {
									value: id,
									label: qtyNames[ id ],
									thumb: <QtyThumb id={ id } accent={ v.cartBtnBg } />,
								} ) ) }
							/>
						</>
					) }

					<SectionHead title={ __( 'Colors', 'reno-cart' ) } />
					<Color label={ __( 'Background', 'reno-cart' ) } value={ v.cartBg } resetTo={ colors.cartBg } onChange={ ( val ) => set( 'cartBg', val ) } />
					<Color label={ __( 'Primary Text', 'reno-cart' ) } value={ v.cartTextColor } resetTo={ colors.cartTextColor } onChange={ ( val ) => set( 'cartTextColor', val ) } />
					<Color
						label={ __( 'Secondary Text', 'reno-cart' ) }
						help={ __( 'Used for labels, notes and other secondary text.', 'reno-cart' ) }
						value={ v.cartTextMuted }
						resetTo={ colors.cartTextMuted }
						onChange={ ( val ) => set( 'cartTextMuted', val ) }
					/>
					<Color
						label={ __( 'Borders & Dividers', 'reno-cart' ) }
						help={ __( 'Used for item dividers, the header and footer lines, and field borders.', 'reno-cart' ) }
						value={ v.cartBorder }
						resetTo={ colors.cartBorder }
						// Back at the style's color, the field border goes back to the style's too.
						onChange={ ( val ) => setMany( { cartBorder: val, cartFieldBorder: val === colors.cartBorder ? colors.cartFieldBorder : val } ) }
					/>
					<Color
						label={ __( 'Accent', 'reno-cart' ) }
						help={ __( 'Colors every button and highlight in the cart.', 'reno-cart' ) }
						value={ v.cartBtnBg }
						resetTo={ colors.cartBtnBg }
						onChange={ ( val ) => set( 'cartBtnBg', val ) }
					/>
					<Color label={ __( 'Accent Text', 'reno-cart' ) } value={ v.cartBtnColor } resetTo={ colors.cartBtnColor } onChange={ ( val ) => set( 'cartBtnColor', val ) } />
					{ isNeo && (
						<>
							<Color
								label={ __( 'Header Background', 'reno-cart' ) }
								help={ __( 'Background of the cart heading bar.', 'reno-cart' ) }
								value={ v.cartHdrBg }
								resetTo={ colors.cartHdrBg }
								onChange={ ( val ) => set( 'cartHdrBg', val ) }
							/>
							<Color label={ __( 'Header Text', 'reno-cart' ) } value={ v.cartHdrText } resetTo={ colors.cartHdrText } onChange={ ( val ) => set( 'cartHdrText', val ) } />
							<Color
								label={ __( 'Item Card Background', 'reno-cart' ) }
								help={ __( 'Background of each product card in the cart.', 'reno-cart' ) }
								value={ v.cartItemBg }
								resetTo={ colors.cartItemBg }
								onChange={ ( val ) => set( 'cartItemBg', val ) }
							/>
						</>
					) }
					{ hasSecondary && (
						<>
							<Color
								label={ __( 'Secondary Button Background', 'reno-cart' ) }
								help={ __( 'Used for the Continue Shopping and View Cart buttons.', 'reno-cart' ) }
								value={ v.cartBtn2Bg }
								resetTo={ colors.cartBtn2Bg }
								onChange={ ( val ) => set( 'cartBtn2Bg', val ) }
							/>
							<Color label={ __( 'Secondary Button Text', 'reno-cart' ) } value={ v.cartBtn2Color } resetTo={ colors.cartBtn2Color } onChange={ ( val ) => set( 'cartBtn2Color', val ) } />
						</>
					) }
					{ v.showRegular && (
						<Color
							label={ __( 'Regular Price', 'reno-cart' ) }
							help={ __( 'Color of the crossed-out original price.', 'reno-cart' ) }
							value={ v.regularColor }
							resetTo={ colors.regularColor }
							onChange={ ( val ) => set( 'regularColor', val ) }
						/>
					) }
					{ v.prodSavings && (
						<Color label={ __( 'Savings Text', 'reno-cart' ) } value={ v.cartSaveColor } resetTo={ colors.cartSaveColor } onChange={ ( val ) => set( 'cartSaveColor', val ) } />
					) }
					{ v.prodLowStock && (
						<>
							<Color label={ __( 'Low Stock Badge Background', 'reno-cart' ) } value={ v.stockBg } resetTo={ colors.stockBg } onChange={ ( val ) => set( 'stockBg', val ) } />
							<Color label={ __( 'Low Stock Badge Text', 'reno-cart' ) } value={ v.stockColor } resetTo={ colors.stockColor } onChange={ ( val ) => set( 'stockColor', val ) } />
						</>
					) }
				</div>
			) }
		</Card>
	);
}

function BubbleCard( { values: v, colors, set, setMany, icons, pages, devices, notify } ) {
	const [ tab, setTab ] = useState( 'general' );
	const styleNames = {
		circle: __( 'Classic circle', 'reno-cart' ),
		pill: __( 'Total pill', 'reno-cart' ),
		tab: __( 'Side tab', 'reno-cart' ),
		card: __( 'Card', 'reno-cart' ),
		stack: __( 'Product stack', 'reno-cart' ),
		capsule: __( 'Bottom capsule', 'reno-cart' ),
	};
	const positionNames = {
		br: __( 'Bottom right', 'reno-cart' ),
		bl: __( 'Bottom left', 'reno-cart' ),
		mr: __( 'Middle right', 'reno-cart' ),
		ml: __( 'Middle left', 'reno-cart' ),
	};
	const units = [ 'px', '%', 'em', 'rem' ];
	const fc = styleNames[ v.bubbleStyle ] ? v.bubbleStyle : 'circle';
	const hasIcon = [ 'circle', 'pill', 'tab', 'card' ].includes( fc );
	// Positions each style can take: Side tab sits on an edge, Bottom
	// capsule is always bottom center (Triggers::bubble_position()).
	const positions = { tab: [ 'mr', 'ml' ], card: [ 'mr', 'ml', 'br', 'bl' ], capsule: [] }[ fc ] || [ 'br', 'bl', 'mr', 'ml' ];
	let position = v.bubblePosition;
	if ( 'tab' === fc && ! positions.includes( position ) ) {
		position = 'bl' === position ? 'ml' : 'mr';
	}
	const cardMiddle = 'card' === fc && [ 'mr', 'ml' ].includes( position );

	function pickStyle( id ) {
		if ( id === fc ) {
			return;
		}
		setMany( bubbleStyleDefaults( id, v ) );
		notify(
			/* translators: %s: floating cart style name, e.g. Side tab. */
			sprintf( __( '%s style applied', 'reno-cart' ), styleNames[ id ] )
		);
	}

	const offsetPair = ( help ) => (
		<PairField
			label={ __( 'Offset', 'reno-cart' ) }
			help={ help }
			units={ units }
			valueX={ v.bubbleOffsetX }
			valueY={ v.bubbleOffsetY }
			onChangeX={ ( val ) => set( 'bubbleOffsetX', val ) }
			onChangeY={ ( val ) => set( 'bubbleOffsetY', val ) }
		/>
	);

	return (
		<Card title={ __( 'Floating Cart', 'reno-cart' ) } hasToggle on={ v.bubbleEnable } onToggle={ () => set( 'bubbleEnable', ! v.bubbleEnable ) }>
			<CardTabs tab={ tab } setTab={ setTab } />
			<div className="shaped-cart-card__rows">
				{ 'general' === tab && (
					<>
						<SectionHead title={ __( 'Button Style', 'reno-cart' ) } />
						<ChoiceCards
							label={ __( 'Floating cart button style', 'reno-cart' ) }
							value={ fc }
							onChange={ pickStyle }
							options={ BUBBLE_STYLES.map( ( id ) => ( {
								value: id,
								label: styleNames[ id ],
								thumb: <BubbleThumb id={ id } accent={ v.bubbleColor } icon={ v.bubbleIconColor } badge={ v.bubbleBadgeColor } />,
							} ) ) }
						/>

						<SectionHead title={ __( 'Display', 'reno-cart' ) } />
						{ positions.length > 0 && (
							<Select
								label={ __( 'Position', 'reno-cart' ) }
								help={ 'tab' === fc ? __( 'It sits on the left or right edge of the screen.', 'reno-cart' ) : undefined }
								value={ position }
								onChange={ ( val ) => set( 'bubblePosition', val ) }
								options={ positions.map( ( id ) => ( { value: id, label: positionNames[ id ] } ) ) }
							/>
						) }
						{ ! [ 'tab', 'card', 'capsule' ].includes( fc ) && offsetPair( __( 'How far the button sits from the screen edges.', 'reno-cart' ) ) }
						{ cardMiddle && (
							<NumberField
								label={ __( 'Edge Gap', 'reno-cart' ) }
								help={ __( 'Space between the card and the edge of the screen.', 'reno-cart' ) }
								units={ units }
								min={ 0 }
								max={ 200 }
								value={ v.bubbleOffsetX }
								onChange={ ( val ) => set( 'bubbleOffsetX', val ) }
							/>
						) }
						{ 'card' === fc && ! cardMiddle && offsetPair( __( 'How far the card sits from the screen edges.', 'reno-cart' ) ) }
						{ 'capsule' === fc && (
							<NumberField
								label={ __( 'Bottom Offset', 'reno-cart' ) }
								help={ __( 'How far the capsule sits from the bottom of the screen. It is always centered.', 'reno-cart' ) }
								units={ units }
								min={ 0 }
								max={ 200 }
								value={ v.bubbleOffsetY }
								onChange={ ( val ) => set( 'bubbleOffsetY', val ) }
							/>
						) }
						{ 'tab' === fc && <Text label={ __( 'Tab Label', 'reno-cart' ) } value={ v.bubbleTabLabel } onChange={ ( val ) => set( 'bubbleTabLabel', val ) } /> }
						{ 'capsule' === fc && <Text label={ __( 'Button Label', 'reno-cart' ) } value={ v.bubbleCapLabel } onChange={ ( val ) => set( 'bubbleCapLabel', val ) } /> }
						{ 'stack' !== fc && (
							<Toggle
								label={ __( 'Show Item Count', 'reno-cart' ) }
								help={ __( 'Shows how many items are in the cart.', 'reno-cart' ) }
								checked={ v.bubbleShowCount }
								onChange={ ( val ) => set( 'bubbleShowCount', val ) }
							/>
						) }
						<Toggle
							label={ __( 'Show Cart Total', 'reno-cart' ) }
							help={ __( 'Shows the cart amount on the floating cart.', 'reno-cart' ) }
							checked={ v.bubbleShowTotal }
							onChange={ ( val ) => set( 'bubbleShowTotal', val ) }
						/>
						{ !! v.bubbleShowTotal && (
							<RadioGroup
								label={ __( 'Amount', 'reno-cart' ) }
								name="bubbleTotalType"
								help={ __( 'Total includes shipping, tax and discounts once they are known.', 'reno-cart' ) }
								value={ v.bubbleTotalType }
								onChange={ ( val ) => set( 'bubbleTotalType', val ) }
								options={ [
									{ value: 'subtotal', label: __( 'Subtotal', 'reno-cart' ) },
									{ value: 'total', label: __( 'Total', 'reno-cart' ) },
								] }
							/>
						) }
						<Toggle
							label={ __( 'Fly to Cart Animation', 'reno-cart' ) }
							help={
								v.autoOpen
									? __( 'Works only when Auto-open on Add is off (Side Cart). The opening drawer already confirms the add.', 'reno-cart' )
									: __( 'The product image flies into this button when a shopper adds to cart.', 'reno-cart' )
							}
							checked={ v.bubbleFly }
							onChange={ ( val ) => set( 'bubbleFly', val ) }
						/>
						{ !! v.bubbleFly && ! v.autoOpen && (
							<RadioGroup
								label={ __( 'Animation Speed', 'reno-cart' ) }
								name="bubbleFlySpeed"
								value={ v.bubbleFlySpeed }
								onChange={ ( val ) => set( 'bubbleFlySpeed', val ) }
								options={ [
									{ value: 'fast', label: __( 'Fast', 'reno-cart' ) },
									{ value: 'normal', label: __( 'Normal', 'reno-cart' ) },
								] }
							/>
						) }
						<Toggle
							label={ __( 'Hide when Cart Is Empty', 'reno-cart' ) }
							help={ __( 'The icon stays hidden until a shopper adds something.', 'reno-cart' ) }
							checked={ v.bubbleHideEmpty }
							onChange={ ( val ) => set( 'bubbleHideEmpty', val ) }
						/>
						<MultiSelect
							label={ __( 'Hide on', 'reno-cart' ) }
							help={ __( 'The icon will not appear on the pages you pick.', 'reno-cart' ) }
							value={ v.bubbleHideOn }
							onChange={ ( val ) => set( 'bubbleHideOn', val ) }
							options={ pages }
						/>
						<MultiSelect label={ __( 'Device Visibility', 'reno-cart' ) } value={ v.bubbleVisibility } onChange={ ( val ) => set( 'bubbleVisibility', val ) } options={ devices } />
					</>
				) }
				{ 'style' === tab && (
					<>
						{ hasIcon && (
							<IconPicker
								label={ __( 'Cart Icon', 'reno-cart' ) }
								help={ 'none' === v.bubbleIcon ? __( 'No icon. Only the count and total show.', 'reno-cart' ) : undefined }
								value={ v.bubbleIcon }
								onChange={ ( val ) => set( 'bubbleIcon', val ) }
								icons={ icons }
								allowNone
							/>
						) }
						{ 'tab' !== fc && 'card' !== fc && (
							<NumberField
								label={ 'circle' === fc ? __( 'Size', 'reno-cart' ) : __( 'Height', 'reno-cart' ) }
								units={ units }
								min={ 24 }
								max={ 96 }
								value={ v.bubbleSize }
								warn={ parseDimension( v.bubbleSize ).value < 44 ? __( 'Below 44px this is smaller than a comfortable tap target on mobile.', 'reno-cart' ) : '' }
								onChange={ ( val ) => set( 'bubbleSize', val ) }
							/>
						) }
						<NumberField label={ __( 'Radius', 'reno-cart' ) } units={ units } min={ 0 } max={ 100 } value={ v.bubbleRadius } onChange={ ( val ) => set( 'bubbleRadius', val ) } />
						<NumberField
							label={ __( 'Border Width', 'reno-cart' ) }
							help={ __( 'Set to 0 for no border.', 'reno-cart' ) }
							unit="px"
							min={ 0 }
							max={ 8 }
							value={ v.bubbleBorderWidth }
							onChange={ ( val ) => set( 'bubbleBorderWidth', val ) }
						/>
						{ Number( v.bubbleBorderWidth ) > 0 && <Color label={ __( 'Border Color', 'reno-cart' ) } value={ v.bubbleBorderColor } resetTo={ colors.bubbleBorderColor } onChange={ ( val ) => set( 'bubbleBorderColor', val ) } /> }
						{ hasIcon && <Color label={ __( 'Background', 'reno-cart' ) } value={ v.bubbleColor } resetTo={ colors.bubbleColor } onChange={ ( val ) => set( 'bubbleColor', val ) } /> }
						{ 'circle' === fc && <Color label={ __( 'Icon Color', 'reno-cart' ) } value={ v.bubbleIconColor } resetTo={ colors.bubbleIconColor } onChange={ ( val ) => set( 'bubbleIconColor', val ) } /> }
						{ [ 'pill', 'tab', 'card' ].includes( fc ) && <Color label={ __( 'Icon and Text Color', 'reno-cart' ) } value={ v.bubbleIconColor } resetTo={ colors.bubbleIconColor } onChange={ ( val ) => set( 'bubbleIconColor', val ) } /> }
						{ 'card' === fc && !! v.bubbleShowTotal && (
							<>
								<Color label={ __( 'Total Background', 'reno-cart' ) } value={ v.bubbleSurface } resetTo={ colors.bubbleSurface } onChange={ ( val ) => set( 'bubbleSurface', val ) } />
								<Color label={ __( 'Total Text Color', 'reno-cart' ) } value={ v.bubbleSurfaceText } resetTo={ colors.bubbleSurfaceText } onChange={ ( val ) => set( 'bubbleSurfaceText', val ) } />
							</>
						) }
						{ 'circle' === fc && (
							<>
								<Color label={ __( 'Count Badge Background', 'reno-cart' ) } value={ v.bubbleBadgeColor } resetTo={ colors.bubbleBadgeColor } onChange={ ( val ) => set( 'bubbleBadgeColor', val ) } />
								<Color label={ __( 'Count Color', 'reno-cart' ) } value={ v.bubbleCountColor } resetTo={ colors.bubbleCountColor } onChange={ ( val ) => set( 'bubbleCountColor', val ) } />
							</>
						) }
						{ ( 'stack' === fc || 'capsule' === fc ) && <Color label={ __( 'Background', 'reno-cart' ) } value={ v.bubbleSurface } resetTo={ colors.bubbleSurface } onChange={ ( val ) => set( 'bubbleSurface', val ) } /> }
						{ ( 'capsule' === fc || ( 'stack' === fc && !! v.bubbleShowTotal ) ) && (
							<Color label={ __( 'Text Color', 'reno-cart' ) } value={ v.bubbleSurfaceText } resetTo={ colors.bubbleSurfaceText } onChange={ ( val ) => set( 'bubbleSurfaceText', val ) } />
						) }
						{ 'stack' === fc && (
							<>
								<Color label={ __( 'Arrow Button Background', 'reno-cart' ) } value={ v.bubbleColor } resetTo={ colors.bubbleColor } onChange={ ( val ) => set( 'bubbleColor', val ) } />
								<Color label={ __( 'Arrow Color', 'reno-cart' ) } value={ v.bubbleIconColor } resetTo={ colors.bubbleIconColor } onChange={ ( val ) => set( 'bubbleIconColor', val ) } />
							</>
						) }
						{ 'capsule' === fc && (
							<>
								<Color label={ __( 'Button Background', 'reno-cart' ) } value={ v.bubbleColor } resetTo={ colors.bubbleColor } onChange={ ( val ) => set( 'bubbleColor', val ) } />
								<Color label={ __( 'Button Text', 'reno-cart' ) } value={ v.bubbleIconColor } resetTo={ colors.bubbleIconColor } onChange={ ( val ) => set( 'bubbleIconColor', val ) } />
							</>
						) }
					</>
				) }
			</div>
		</Card>
	);
}

function MenuCard( { values: v, colors, set, icons, pages, menus, notify } ) {
	const [ tab, setTab ] = useState( 'general' );
	const menuOptions = [ { value: '', label: __( 'Select a menu', 'reno-cart' ) }, ...menus ];

	return (
		<Card title={ __( 'Menu Cart', 'reno-cart' ) } hasToggle on={ v.menuEnable } onToggle={ () => set( 'menuEnable', ! v.menuEnable ) }>
			<CardTabs tab={ tab } setTab={ setTab } />
			<div className="shaped-cart-card__rows">
				{ 'general' === tab && (
					<>
						<Toggle
							label={ __( 'Show Count Badge', 'reno-cart' ) }
							help={ __( 'Shows how many items are in the cart.', 'reno-cart' ) }
							checked={ v.menuShowCount }
							onChange={ ( val ) => set( 'menuShowCount', val ) }
						/>
						<Toggle
							label={ __( 'Show Cart Total', 'reno-cart' ) }
							help={ __( 'Shows the cart total beside the icon.', 'reno-cart' ) }
							checked={ v.menuShowTotal }
							onChange={ ( val ) => set( 'menuShowTotal', val ) }
						/>
						<MultiSelect label={ __( 'Hide on', 'reno-cart' ) } value={ v.menuHideOn } onChange={ ( val ) => set( 'menuHideOn', val ) } options={ pages } />
						<Select
							label={ __( 'Add to Menu', 'reno-cart' ) }
							help={ __( 'The cart menu item will be added as the last item in the menu.', 'reno-cart' ) }
							value={ v.menuAddTo }
							onChange={ ( val ) => set( 'menuAddTo', val ) }
							options={ menuOptions }
						/>
						<CodeRow label={ __( 'Shortcode', 'reno-cart' ) } help={ __( 'Paste this anywhere you want the cart icon to appear.', 'reno-cart' ) } value="[shaped_cart_menu]" notify={ notify } />
					</>
				) }
				{ 'style' === tab && (
					<>
						<IconPicker label={ __( 'Cart Icon', 'reno-cart' ) } value={ v.menuIconKey } onChange={ ( val ) => set( 'menuIconKey', val ) } icons={ icons } />
						<NumberField label={ __( 'Icon Size', 'reno-cart' ) } units={ [ 'px', '%', 'em', 'rem' ] } min={ 12 } max={ 100 } value={ v.menuIconSize } onChange={ ( val ) => set( 'menuIconSize', val ) } />
						<Color label={ __( 'Icon Color', 'reno-cart' ) } value={ v.menuTextColor } resetTo={ colors.menuTextColor } onChange={ ( val ) => set( 'menuTextColor', val ) } />
						<Color label={ __( 'Count Badge Background', 'reno-cart' ) } value={ v.menuCountBg } resetTo={ colors.menuCountBg } onChange={ ( val ) => set( 'menuCountBg', val ) } />
						<Color label={ __( 'Count Color', 'reno-cart' ) } value={ v.menuCountColor } resetTo={ colors.menuCountColor } onChange={ ( val ) => set( 'menuCountColor', val ) } />
					</>
				) }
			</div>
		</Card>
	);
}

export default function SideCartScreen( { values, defaults, set, setMany, icons, pages, devices, menus, cartStep, setCartStep, notify } ) {
	const colors = colorDefaults( values, defaults );
	const steps = [
		[ 'drawer', __( 'Side cart', 'reno-cart' ) ],
		[ 'triggers', __( 'Triggers', 'reno-cart' ) ],
	];

	return (
		<>
			<div className="shaped-cart-steps">
				{ steps.map( ( [ id, label ], i ) => (
					<div key={ id } style={ { display: 'flex', alignItems: 'center' } }>
						<button
							type="button"
							className={ 'shaped-cart-steps__btn' + ( cartStep === id ? ' is-active' : '' ) }
							onClick={ () => setCartStep( id ) }
						>
							<span className="shaped-cart-steps__num">{ i + 1 }</span>
							{ label }
						</button>
						{ i < steps.length - 1 && <span className="shaped-cart-steps__line" /> }
					</div>
				) ) }
			</div>

			{ 'drawer' === cartStep && <DrawerCard values={ values } colors={ colors } set={ set } setMany={ setMany } icons={ icons } notify={ notify } /> }
			{ 'triggers' === cartStep && (
				<>
					<BubbleCard values={ values } colors={ colors } set={ set } setMany={ setMany } icons={ icons } pages={ pages } devices={ devices } notify={ notify } />
					<MenuCard values={ values } colors={ colors } set={ set } icons={ icons } pages={ pages } menus={ menus } notify={ notify } />
				</>
			) }
		</>
	);
}
