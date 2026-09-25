/**
 * "Settings" screen — a single Advanced tab (Language, License, and
 * Analytics from the wider ShapedCart product vision are out of scope for
 * this build; see the plan's Context section for why).
 */
import { __ } from '@wordpress/i18n';
import { Toggle, DangerRow, Card } from '../components/fields';

export default function SettingsScreen( { values: v, set, onReset } ) {
	return (
		<div className="shaped-cart-settings">
			<Card>
				<div className="shaped-cart-card__rows is-flush">
					<Toggle
						label={ __( 'Enable ShapedCart', 'reno-cart' ) }
						help={ __( 'Turn this off and shoppers get your theme cart again; your settings are kept.', 'reno-cart' ) }
						checked={ v.enabled }
						onChange={ ( val ) => set( 'enabled', val ) }
					/>
					<Toggle
						label={ __( 'Delete Data on Uninstall', 'reno-cart' ) }
						help={ __( 'Removes your settings when the plugin is deleted.', 'reno-cart' ) }
						checked={ v.deleteData }
						onChange={ ( val ) => set( 'deleteData', val ) }
					/>
					<DangerRow
						label={ __( 'Reset', 'reno-cart' ) }
						help={ __( 'Puts every setting back to its default.', 'reno-cart' ) }
						actionLabel={ __( 'Reset All Settings', 'reno-cart' ) }
						onAction={ onReset }
					/>
				</div>
			</Card>
		</div>
	);
}
