/**
 * "Side Cart" screen: the Drawer settings and the Triggers (floating
 * bubble + menu cart) settings, as two sub-tabs.
 */
import { useState } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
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
} from '../components/fields';
import { parseDimension } from '../utils';

function DrawerCard( { values: v, set, icons } ) {
	const [ tab, setTab ] = useState( 'general' );
	const opening = 'modal' === v.cartOpen ? 'modal' : 'side-' + v.cartSide;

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
					<Toggle label={ __( 'Show item count in heading', 'reno-cart' ) } checked={ v.hdrShowCount } onChange={ ( val ) => set( 'hdrShowCount', val ) } />
					<Toggle label={ __( 'Show cart icon in heading', 'reno-cart' ) } checked={ v.hdrShowIcon } onChange={ ( val ) => set( 'hdrShowIcon', val ) } />
					<Toggle
						label={ __( 'Auto-open on add', 'reno-cart' ) }
						help={ __( 'The cart slides open every time a shopper adds a product.', 'reno-cart' ) }
						checked={ v.autoOpen }
						onChange={ ( val ) => set( 'autoOpen', val ) }
					/>

					<SectionHead title={ __( 'Cart Items', 'reno-cart' ) } />
					<Toggle label={ __( 'Show variation attributes', 'reno-cart' ) } checked={ v.prodShowVariation } onChange={ ( val ) => set( 'prodShowVariation', val ) } />
					<Toggle
						label={ __( 'Show regular price', 'reno-cart' ) }
						help={ __( 'Shows the original price crossed out beside the sale price.', 'reno-cart' ) }
						checked={ v.showRegular }
						onChange={ ( val ) => set( 'showRegular', val ) }
					/>
					<Toggle label={ __( 'Show savings', 'reno-cart' ) } checked={ v.prodSavings } onChange={ ( val ) => set( 'prodSavings', val ) } />
					{ v.prodSavings && (
						<Text
							label={ __( 'Savings text', 'reno-cart' ) }
							help={ __( 'Use {saving_percentage} or {saving_amount}.', 'reno-cart' ) }
							value={ v.savingsText }
							onChange={ ( val ) => set( 'savingsText', val ) }
						/>
					) }
					<Toggle
						label={ __( 'Show custom details', 'reno-cart' ) }
						help={ __( 'Shows extra details added to a cart item, like a personalised name or gift message from a product add-on plugin.', 'reno-cart' ) }
						checked={ v.prodShowItemData }
						onChange={ ( val ) => set( 'prodShowItemData', val ) }
					/>
					<Toggle
						label={ __( 'Show quantity selector', 'reno-cart' ) }
						help={ __( 'Turn off if you sell one-of-a-kind items. Products set to "Sold individually" never show it.', 'reno-cart' ) }
						checked={ v.prodShowQty }
						onChange={ ( val ) => set( 'prodShowQty', val ) }
					/>
					<Toggle
						label={ __( 'Show low stock badge', 'reno-cart' ) }
						help={ __( 'Adds a badge to items running low, for products that track stock.', 'reno-cart' ) }
						checked={ v.prodLowStock }
						onChange={ ( val ) => set( 'prodLowStock', val ) }
					/>
					{ v.prodLowStock && (
						<>
							<NumberField
								label={ __( 'Show badge at or below', 'reno-cart' ) }
								help={ __( 'The badge appears once stock drops to this number.', 'reno-cart' ) }
								value={ v.stockThreshold }
								min={ 1 }
								max={ 1000 }
								onChange={ ( val ) => set( 'stockThreshold', val ) }
							/>
							<Text
								label={ __( 'Badge text', 'reno-cart' ) }
								help={ __( 'Use {qty} for the remaining stock.', 'reno-cart' ) }
								value={ v.stockText }
								onChange={ ( val ) => set( 'stockText', val ) }
							/>
						</>
					) }

					<SectionHead title={ __( 'Coupon Field', 'reno-cart' ) } />
					<Toggle label={ __( 'Coupon field', 'reno-cart' ) } checked={ v.couponEnable } onChange={ ( val ) => set( 'couponEnable', val ) } />
					{ v.couponEnable && (
						<>
							<RadioGroup
								label={ __( 'Default state', 'reno-cart' ) }
								name="couponState"
								value={ v.couponState }
								onChange={ ( val ) => set( 'couponState', val ) }
								options={ [
									{ value: 'collapsed', label: __( 'Collapsed', 'reno-cart' ) },
									{ value: 'expanded', label: __( 'Expanded', 'reno-cart' ) },
								] }
							/>
							<Text label={ __( 'Coupon heading', 'reno-cart' ) } value={ v.couponLabel } onChange={ ( val ) => set( 'couponLabel', val ) } />
							<Text label={ __( 'Coupon field placeholder', 'reno-cart' ) } value={ v.couponPlaceholder } onChange={ ( val ) => set( 'couponPlaceholder', val ) } />
							<Text label={ __( 'Coupon button label', 'reno-cart' ) } value={ v.couponButton } onChange={ ( val ) => set( 'couponButton', val ) } />
						</>
					) }

					<SectionHead title={ __( 'Cart Summary', 'reno-cart' ) } />
					<Toggle label={ __( 'Show subtotal', 'reno-cart' ) } checked={ v.showSubtotal } onChange={ ( val ) => set( 'showSubtotal', val ) } />
					{ v.showSubtotal && (
						<Text label={ __( 'Subtotal label', 'reno-cart' ) } value={ v.subtotalLabel } onChange={ ( val ) => set( 'subtotalLabel', val ) } />
					) }
					<Toggle
						label={ __( 'Show shipping', 'reno-cart' ) }
						help={ __( 'Shows the calculated shipping cost, or "Free!" — only appears once shipping applies to the cart.', 'reno-cart' ) }
						checked={ v.showShipping }
						onChange={ ( val ) => set( 'showShipping', val ) }
					/>
					{ v.showShipping && (
						<Text label={ __( 'Shipping label', 'reno-cart' ) } value={ v.shippingLabel } onChange={ ( val ) => set( 'shippingLabel', val ) } />
					) }
					<Toggle
						label={ __( 'Show total', 'reno-cart' ) }
						help={ __( 'The cart’s grand total, after any applied discount.', 'reno-cart' ) }
						checked={ v.showTotal }
						onChange={ ( val ) => set( 'showTotal', val ) }
					/>
					{ v.showTotal && (
						<>
							<RadioGroup
								label={ __( 'Display total as', 'reno-cart' ) }
								name="totalStyle"
								value={ v.totalStyle }
								onChange={ ( val ) => set( 'totalStyle', val ) }
								options={ [
									{ value: 'priceOnly', label: __( 'Total only', 'reno-cart' ) },
									{ value: 'regularSale', label: __( 'Total with savings', 'reno-cart' ) },
								] }
							/>
							<Text label={ __( 'Total label', 'reno-cart' ) } value={ v.totalLabel } onChange={ ( val ) => set( 'totalLabel', val ) } />
						</>
					) }
					<Text
						label={ __( 'Shipping note', 'reno-cart' ) }
						help={ __( 'The drawer has no address, so it cannot show a real shipping cost — this note explains why.', 'reno-cart' ) }
						value={ v.sumNote }
						onChange={ ( val ) => set( 'sumNote', val ) }
					/>

					<SectionHead title={ __( 'Checkout Section', 'reno-cart' ) } />
					<Text label={ __( 'Checkout button label', 'reno-cart' ) } value={ v.checkoutLabel } onChange={ ( val ) => set( 'checkoutLabel', val ) } />
					<Toggle
						label={ __( 'Show cart total on button', 'reno-cart' ) }
						help={ __( 'Adds the cart total, after any applied discount, to the checkout button label.', 'reno-cart' ) }
						checked={ v.checkoutTotal }
						onChange={ ( val ) => set( 'checkoutTotal', val ) }
					/>
					<Toggle label={ __( 'Continue shopping button', 'reno-cart' ) } checked={ v.continueShopping } onChange={ ( val ) => set( 'continueShopping', val ) } />
					{ v.continueShopping && (
						<>
							<Text label={ __( 'Continue shopping label', 'reno-cart' ) } value={ v.continueLabel } onChange={ ( val ) => set( 'continueLabel', val ) } />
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
								<Text label={ __( 'Custom URL', 'reno-cart' ) } type="url" value={ v.continueUrl } onChange={ ( val ) => set( 'continueUrl', val ) } />
							) }
						</>
					) }
					<Toggle label={ __( 'View cart button', 'reno-cart' ) } checked={ v.viewCartLink } onChange={ ( val ) => set( 'viewCartLink', val ) } />
					{ v.viewCartLink && (
						<Text label={ __( 'View cart label', 'reno-cart' ) } value={ v.viewCartLabel } onChange={ ( val ) => set( 'viewCartLabel', val ) } />
					) }

					<SectionHead title={ __( 'Empty State', 'reno-cart' ) } />
					<Text label={ __( 'Heading', 'reno-cart' ) } value={ v.emptyHeading } onChange={ ( val ) => set( 'emptyHeading', val ) } />
					<Text label={ __( 'Message', 'reno-cart' ) } value={ v.emptyMessage } onChange={ ( val ) => set( 'emptyMessage', val ) } />
					<Text label={ __( 'Button label', 'reno-cart' ) } value={ v.emptyButton } onChange={ ( val ) => set( 'emptyButton', val ) } />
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
						label={ __( 'Corner radius', 'reno-cart' ) }
						units={ [ 'px', '%', 'em', 'rem' ] }
						min={ 0 }
						max={ 40 }
						value={ v.cartBtnRadius }
						onChange={ ( val ) => set( 'cartBtnRadius', val ) }
					/>
					{ v.hdrShowIcon && (
						<IconPicker label={ __( 'Cart icon', 'reno-cart' ) } value={ v.hdrIconKey } onChange={ ( val ) => set( 'hdrIconKey', val ) } icons={ icons } />
					) }

					<SectionHead title={ __( 'Colors', 'reno-cart' ) } />
					<Color label={ __( 'Background', 'reno-cart' ) } value={ v.cartBg } onChange={ ( val ) => set( 'cartBg', val ) } />
					<Color label={ __( 'Primary text', 'reno-cart' ) } value={ v.cartTextColor } onChange={ ( val ) => set( 'cartTextColor', val ) } />
					<Color
						label={ __( 'Secondary text', 'reno-cart' ) }
						help={ __( 'Used for labels, notes, and other secondary text.', 'reno-cart' ) }
						value={ v.cartTextMuted }
						onChange={ ( val ) => set( 'cartTextMuted', val ) }
					/>
					<Color
						label={ __( 'Borders & dividers', 'reno-cart' ) }
						help={ __( 'Used for item dividers, the header/footer lines, and field borders.', 'reno-cart' ) }
						value={ v.cartBorder }
						onChange={ ( val ) => set( 'cartBorder', val ) }
					/>
					<Color
						label={ __( 'Accent', 'reno-cart' ) }
						help={ __( 'Colors every button and highlight in the cart.', 'reno-cart' ) }
						value={ v.cartBtnBg }
						onChange={ ( val ) => set( 'cartBtnBg', val ) }
					/>
					<Color label={ __( 'Accent text', 'reno-cart' ) } value={ v.cartBtnColor } onChange={ ( val ) => set( 'cartBtnColor', val ) } />
					{ v.showRegular && (
						<Color
							label={ __( 'Regular price', 'reno-cart' ) }
							help={ __( 'Color of the crossed-out original price.', 'reno-cart' ) }
							value={ v.regularColor }
							onChange={ ( val ) => set( 'regularColor', val ) }
						/>
					) }
					{ v.prodSavings && (
						<Color label={ __( 'Savings text', 'reno-cart' ) } value={ v.cartSaveColor } onChange={ ( val ) => set( 'cartSaveColor', val ) } />
					) }
				</div>
			) }
		</Card>
	);
}

function BubbleCard( { values: v, set, icons, pages, devices } ) {
	const [ tab, setTab ] = useState( 'general' );

	return (
		<Card title={ __( 'Floating Cart', 'reno-cart' ) } hasToggle on={ v.bubbleEnable } onToggle={ () => set( 'bubbleEnable', ! v.bubbleEnable ) }>
			<CardTabs tab={ tab } setTab={ setTab } />
			<div className="shaped-cart-card__rows">
				{ 'general' === tab && (
					<>
						<Select
							label={ __( 'Position', 'reno-cart' ) }
							value={ v.bubblePosition }
							onChange={ ( val ) => set( 'bubblePosition', val ) }
							options={ [
								{ value: 'br', label: __( 'Bottom right', 'reno-cart' ) },
								{ value: 'bl', label: __( 'Bottom left', 'reno-cart' ) },
								{ value: 'mr', label: __( 'Middle right', 'reno-cart' ) },
								{ value: 'ml', label: __( 'Middle left', 'reno-cart' ) },
							] }
						/>
						<PairField
							label={ __( 'Offset', 'reno-cart' ) }
							help={ __( 'How far the icon sits from the screen edges.', 'reno-cart' ) }
							units={ [ 'px', '%', 'em', 'rem' ] }
							valueX={ v.bubbleOffsetX }
							valueY={ v.bubbleOffsetY }
							onChangeX={ ( val ) => set( 'bubbleOffsetX', val ) }
							onChangeY={ ( val ) => set( 'bubbleOffsetY', val ) }
						/>
						<Toggle label={ __( 'Show count badge', 'reno-cart' ) } checked={ v.bubbleShowCount } onChange={ ( val ) => set( 'bubbleShowCount', val ) } />
						<Toggle
							label={ __( 'Hide when cart is empty', 'reno-cart' ) }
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
						<IconPicker label={ __( 'Cart Icon', 'reno-cart' ) } value={ v.bubbleIcon } onChange={ ( val ) => set( 'bubbleIcon', val ) } icons={ icons } />
						<NumberField
							label={ __( 'Size', 'reno-cart' ) }
							units={ [ 'px', '%', 'em', 'rem' ] }
							min={ 24 }
							max={ 96 }
							value={ v.bubbleSize }
							warn={ parseDimension( v.bubbleSize ).value < 44 ? __( 'Below 44px this is smaller than a comfortable tap target on mobile.', 'reno-cart' ) : '' }
							onChange={ ( val ) => set( 'bubbleSize', val ) }
						/>
						<NumberField label={ __( 'Radius', 'reno-cart' ) } units={ [ 'px', '%', 'em', 'rem' ] } min={ 0 } max={ 100 } value={ v.bubbleRadius } onChange={ ( val ) => set( 'bubbleRadius', val ) } />
						<Color label={ __( 'Background', 'reno-cart' ) } value={ v.bubbleColor } onChange={ ( val ) => set( 'bubbleColor', val ) } />
						<Color label={ __( 'Icon Color', 'reno-cart' ) } value={ v.bubbleIconColor } onChange={ ( val ) => set( 'bubbleIconColor', val ) } />
						<Color label={ __( 'Count Badge Background', 'reno-cart' ) } value={ v.bubbleBadgeColor } onChange={ ( val ) => set( 'bubbleBadgeColor', val ) } />
						<Color label={ __( 'Count Color', 'reno-cart' ) } value={ v.bubbleCountColor } onChange={ ( val ) => set( 'bubbleCountColor', val ) } />
					</>
				) }
			</div>
		</Card>
	);
}

function MenuCard( { values: v, set, icons, pages, menus, notify } ) {
	const [ tab, setTab ] = useState( 'general' );
	const menuOptions = [ { value: '', label: __( 'Select a menu', 'reno-cart' ) }, ...menus ];

	return (
		<Card title={ __( 'Menu Cart', 'reno-cart' ) } hasToggle on={ v.menuEnable } onToggle={ () => set( 'menuEnable', ! v.menuEnable ) }>
			<CardTabs tab={ tab } setTab={ setTab } />
			<div className="shaped-cart-card__rows">
				{ 'general' === tab && (
					<>
						<Toggle label={ __( 'Show count badge', 'reno-cart' ) } checked={ v.menuShowCount } onChange={ ( val ) => set( 'menuShowCount', val ) } />
						<Toggle
							label={ __( 'Show cart total', 'reno-cart' ) }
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
						<Color label={ __( 'Icon Color', 'reno-cart' ) } value={ v.menuTextColor } onChange={ ( val ) => set( 'menuTextColor', val ) } />
						<Color label={ __( 'Count Badge Background', 'reno-cart' ) } value={ v.menuCountBg } onChange={ ( val ) => set( 'menuCountBg', val ) } />
						<Color label={ __( 'Count Color', 'reno-cart' ) } value={ v.menuCountColor } onChange={ ( val ) => set( 'menuCountColor', val ) } />
					</>
				) }
			</div>
		</Card>
	);
}

export default function SideCartScreen( { values, set, icons, pages, devices, menus, cartStep, setCartStep, notify } ) {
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

			{ 'drawer' === cartStep && <DrawerCard values={ values } set={ set } icons={ icons } /> }
			{ 'triggers' === cartStep && (
				<>
					<BubbleCard values={ values } set={ set } icons={ icons } pages={ pages } devices={ devices } />
					<MenuCard values={ values } set={ set } icons={ icons } pages={ pages } menus={ menus } notify={ notify } />
				</>
			) }
		</>
	);
}
