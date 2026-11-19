/**
 * "Upsells" screen: the Free shipping bar card.
 */
import { useState, createInterpolateElement } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { Text, NumberField, RadioGroup, Color, Card, CardTabs } from '../components/fields';
import { admin } from '../api';

/**
 * Where the bar's goal comes from: the Free shipping method's minimum order
 * amount in WooCommerce's shipping settings (see Free_Shipping on the PHP
 * side). Warns when there's no such goal, since the bar then stays hidden.
 */
function GoalNote() {
	const shipping = admin.shipping || {};
	const goals = shipping.goals || [];
	const amounts = [ ...new Set( goals.map( ( g ) => g.amount ) ) ];
	const link = <a href={ shipping.settingsUrl } target="_blank" rel="noreferrer" />;

	let body;
	if ( false === shipping.enabled ) {
		body = createInterpolateElement(
			__( 'Shipping is turned off in WooCommerce, so the bar stays hidden. Turn it on in your <a>shipping settings</a>.', 'reno-cart' ),
			{ a: link }
		);
	} else if ( ! goals.length ) {
		body = createInterpolateElement(
			__( 'No free shipping method has a minimum order amount, so the bar stays hidden. Set one up in your WooCommerce <a>shipping settings</a>.', 'reno-cart' ),
			{ a: link }
		);
	} else if ( 1 === amounts.length ) {
		body = createInterpolateElement(
			/* translators: %s: free shipping minimum order amount, e.g. "$75.00". */
			sprintf( __( 'Free shipping goal: %s, taken from your WooCommerce <a>shipping settings</a>.', 'reno-cart' ), amounts[ 0 ] ),
			{ a: link }
		);
	} else {
		body = (
			<>
				{ createInterpolateElement(
					__( 'Free shipping goals, taken from your WooCommerce <a>shipping settings</a>. Shoppers see the goal for their shipping zone:', 'reno-cart' ),
					{ a: link }
				) }
				<ul className="shaped-cart-info-box__list">
					{ goals.map( ( g ) => (
						<li key={ g.zone }>
							{ g.zone }: <strong>{ g.amount }</strong>
						</li>
					) ) }
				</ul>
			</>
		);
	}

	const warn = false === shipping.enabled || ! goals.length;

	return <div className={ 'shaped-cart-info-box' + ( warn ? ' is-warning' : '' ) }>{ body }</div>;
}

function FreeShippingCard( { values: v, set } ) {
	const [ tab, setTab ] = useState( 'general' );

	return (
		<Card
			title={ __( 'Free shipping bar', 'reno-cart' ) }
			hasToggle
			on={ v.freeShippingEnable }
			onToggle={ () => set( 'freeShippingEnable', ! v.freeShippingEnable ) }
		>
			<CardTabs tab={ tab } setTab={ setTab } />
			<div className="shaped-cart-card__rows">
				{ 'general' === tab && (
					<>
						<GoalNote />
						<Text
							label={ __( 'In-progress Label', 'reno-cart' ) }
							desc={ __( 'Use {remaining_amount} for the amount left to spend.', 'reno-cart' ) }
							value={ v.freeShippingText }
							onChange={ ( val ) => set( 'freeShippingText', val ) }
						/>
						<Text
							label={ __( 'Reached Label', 'reno-cart' ) }
							value={ v.freeShippingReachedText }
							onChange={ ( val ) => set( 'freeShippingReachedText', val ) }
						/>
						<RadioGroup
							label={ __( 'Placement', 'reno-cart' ) }
							name="freeShippingPlacement"
							value={ v.freeShippingPlacement }
							onChange={ ( val ) => set( 'freeShippingPlacement', val ) }
							options={ [
								{ value: 'header', label: __( 'Under header', 'reno-cart' ) },
								{ value: 'subtotal', label: __( 'Under subtotal', 'reno-cart' ) },
							] }
						/>
					</>
				) }
				{ 'style' === tab && (
					<>
						<Color label={ __( 'Progress Fill Color', 'reno-cart' ) } value={ v.freeShippingFill } onChange={ ( val ) => set( 'freeShippingFill', val ) } />
						<Color label={ __( 'Track Color', 'reno-cart' ) } value={ v.freeShippingTrack } onChange={ ( val ) => set( 'freeShippingTrack', val ) } />
						<NumberField
							label={ __( 'Bar Height', 'reno-cart' ) }
							unit="px"
							min={ 2 }
							max={ 24 }
							value={ v.freeShippingHeight }
							onChange={ ( val ) => set( 'freeShippingHeight', val ) }
						/>
					</>
				) }
			</div>
		</Card>
	);
}

export default function UpsellsScreen( { values, set } ) {
	return <FreeShippingCard values={ values } set={ set } />;
}
