/**
 * Top-level admin app: loads settings, owns save/dirty state, and switches
 * between the Side Cart, Upsells and Settings screens.
 */
import { useEffect, useState, useCallback, useRef, useLayoutEffect } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { api, admin } from './api';
import SideCartScreen from './screens/side-cart';
import UpsellsScreen from './screens/upsells';
import SettingsScreen from './screens/settings';
import Preview from './components/preview';
import ConfirmDialog from './components/confirm-dialog';

function isEqual( a, b ) {
	return JSON.stringify( a ) === JSON.stringify( b );
}

const SCREEN_TITLES = {
	cart: __( 'Side Cart', 'reno-cart' ),
	upsells: __( 'Upsells', 'reno-cart' ),
	settings: __( 'Settings', 'reno-cart' ),
};

/**
 * The "?" help button in the header and its dropdown — documentation
 * points at the ShapedCart docs site, support at ShapedPlugin's ticket form.
 */
function HelpMenu() {
	const [ open, setOpen ] = useState( false );
	const ref = useRef( null );

	useEffect( () => {
		if ( ! open ) {
			return;
		}
		function onDocDown( e ) {
			if ( ref.current && ! ref.current.contains( e.target ) ) {
				setOpen( false );
			}
		}
		function onKeyDown( e ) {
			if ( 'Escape' === e.key ) {
				setOpen( false );
			}
		}
		document.addEventListener( 'mousedown', onDocDown );
		document.addEventListener( 'keydown', onKeyDown );
		return () => {
			document.removeEventListener( 'mousedown', onDocDown );
			document.removeEventListener( 'keydown', onKeyDown );
		};
	}, [ open ] );

	const items = [
		{
			label: __( 'Documentation', 'reno-cart' ),
			icon: 'dashicons-media-document',
			href: 'https://docs.shapedcart.com/',
		},
		{
			label: __( 'Support', 'reno-cart' ),
			icon: 'dashicons-sos',
			href: 'https://wordpress.org/support/plugin/reno-cart/',
		},
	];

	return (
		<div className="shaped-cart-help" ref={ ref }>
			<button
				type="button"
				className={ 'shaped-cart-admin__icon-btn' + ( open ? ' is-active' : '' ) }
				aria-label={ __( 'Help and resources', 'reno-cart' ) }
				aria-expanded={ open }
				onClick={ () => setOpen( ! open ) }
			>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
					<circle cx="12" cy="12" r="9" />
					<path d="M9.6 9.2a2.5 2.5 0 1 1 2.9 3.1v1.2" />
					<path d="M12.5 16.7h.01" />
				</svg>
			</button>
			{ open && (
				<div className="shaped-cart-help__menu">
					{ items.map( ( item ) => (
						<a key={ item.label } href={ item.href } target="_blank" rel="noreferrer" className="shaped-cart-help__item">
							<span className={ 'dashicons ' + item.icon } />
							{ item.label }
						</a>
					) ) }
				</div>
			) }
		</div>
	);
}

/**
 * The preview state to show after a field changes (set() in the design): an
 * Empty State field shows the empty cart, any other field the cart with
 * items. A free shipping field keeps "Goal reached" while it's showing, so
 * editing the reached label doesn't hide it.
 *
 * @param {string} key     Setting key.
 * @param {string} current Current preview state.
 * @return {string} The preview state.
 */
function previewStateFor( key, current ) {
	if ( /^empty/.test( key ) ) {
		return 'empty';
	}
	if ( /^freeShipping/.test( key ) && 'reached' === current ) {
		return 'reached';
	}
	return 'items';
}

export default function App() {
	const [ loaded, setLoaded ] = useState( false );
	const [ error, setError ] = useState( '' );
	const [ values, setValues ] = useState( {} );
	const [ saved, setSaved ] = useState( {} );
	const [ defaults, setDefaults ] = useState( {} );
	const [ icons, setIcons ] = useState( [] );
	const [ pages, setPages ] = useState( [] );
	const [ devices, setDevices ] = useState( [] );
	const [ menus, setMenus ] = useState( [] );
	const [ screen, setScreen ] = useState( 'cart' );
	const [ cartStep, setCartStep ] = useState( 'drawer' );
	const [ saving, setSaving ] = useState( false );
	const [ toast, setToast ] = useState( '' );
	const [ resetOpen, setResetOpen ] = useState( false );
	const [ resetBusy, setResetBusy ] = useState( false );
	const [ resetError, setResetError ] = useState( '' );
	const resetOpener = useRef( null );
	const [ previewOn, setPreviewOn ] = useState( true );
	const [ previewDevice, setPreviewDevice ] = useState( 'desktop' );
	const [ pvState, setPvState ] = useState( 'items' );
	const [ indicator, setIndicator ] = useState( { left: 0, width: 0 } );

	const navRef = useRef( null );

	useEffect( () => {
		api.getSettings()
			.then( ( res ) => {
				setValues( res.values );
				setSaved( res.values );
				setDefaults( res.defaults );
				setIcons( res.icons );
				setPages( res.pages );
				setDevices( res.devices );
				setLoaded( true );
			} )
			.catch( ( err ) => setError( err.message || String( err ) ) );

		api.listMenus()
			.then( setMenus )
			.catch( () => setMenus( [] ) );
	}, [] );

	useEffect( () => {
		if ( ! toast ) {
			return;
		}
		const t = setTimeout( () => setToast( '' ), 3500 );
		return () => clearTimeout( t );
	}, [ toast ] );

	const dirty = ! isEqual( values, saved );

	useEffect( () => {
		function onBeforeUnload( e ) {
			if ( dirty ) {
				e.preventDefault();
				e.returnValue = '';
			}
		}
		window.addEventListener( 'beforeunload', onBeforeUnload );
		return () => window.removeEventListener( 'beforeunload', onBeforeUnload );
	}, [ dirty ] );

	useLayoutEffect( () => {
		function measure() {
			const el = navRef.current;
			if ( ! el ) {
				return;
			}
			const btn = el.querySelector( 'button[data-active="1"]' );
			if ( ! btn ) {
				return;
			}
			setIndicator( { left: btn.offsetLeft, width: btn.offsetWidth } );
		}
		measure();
		window.addEventListener( 'resize', measure );
		return () => window.removeEventListener( 'resize', measure );
	}, [ screen, loaded ] );

	const set = useCallback( ( key, value ) => {
		setValues( ( prev ) => ( { ...prev, [ key ]: value } ) );
		setPvState( ( prev ) => previewStateFor( key, prev ) );
	}, [] );

	// Several settings in one update: a cart style preset, or the border
	// color that also sets the field border.
	const setMany = useCallback( ( patch ) => {
		setValues( ( prev ) => ( { ...prev, ...patch } ) );
		setPvState( 'items' );
	}, [] );

	function save() {
		setSaving( true );
		api.saveSettings( values )
			.then( ( res ) => {
				setValues( res.values );
				setSaved( res.values );
				setToast( __( 'Settings saved.', 'reno-cart' ) );
			} )
			.catch( ( err ) => {
				setToast( err.message || __( 'Could not save settings.', 'reno-cart' ) );
			} )
			.finally( () => setSaving( false ) );
	}

	function reset( e ) {
		resetOpener.current = e && e.currentTarget;
		setResetError( '' );
		setResetOpen( true );
	}

	function doReset() {
		setResetBusy( true );
		setResetError( '' );
		api.resetSettings()
			.then( ( res ) => {
				setValues( res.values );
				setSaved( res.values );
				setResetOpen( false );
				setToast( __( 'Settings reset to defaults.', 'reno-cart' ) );
			} )
			.catch( () => setResetError( __( 'Couldn’t reset settings. Please try again.', 'reno-cart' ) ) )
			.finally( () => setResetBusy( false ) );
	}

	if ( error ) {
		return <div className="notice notice-error"><p>{ error }</p></div>;
	}

	if ( ! loaded ) {
		return (
			<div className="shaped-cart-admin-loading">
				<span className="shaped-cart-admin-loading__spinner" aria-hidden="true" />
				<span>{ __( 'Loading…', 'reno-cart' ) }</span>
			</div>
		);
	}

	const hasPreview = 'settings' !== screen;
	const showPreview = previewOn && hasPreview;
	const navItems = [
		[ 'cart', __( 'Side Cart', 'reno-cart' ) ],
		[ 'upsells', __( 'Upsells', 'reno-cart' ) ],
		[ 'settings', __( 'Settings', 'reno-cart' ) ],
	];

	return (
		<div className="shaped-cart-admin">
			<header className="shaped-cart-admin__header">
				<div className="shaped-cart-admin__header-inner">
					<div className="shaped-cart-admin__brand">
						<img
							className="shaped-cart-admin__brand-logo"
							src={ ( admin.pluginUrl || '' ) + 'assets/images/shaped-cart-logo.svg' }
							alt={ __( 'ShapedCart', 'reno-cart' ) }
						/>
						<span className="shaped-cart-admin__brand-version">v{ admin.version || '1.0.0' }</span>
					</div>
					<nav ref={ navRef } className="shaped-cart-admin__nav" aria-label={ __( 'ShapedCart sections', 'reno-cart' ) }>
						<span
							className="shaped-cart-admin__nav-indicator"
							style={ { left: indicator.left + 'px', width: indicator.width + 'px' } }
						/>
						{ navItems.map( ( [ id, label ] ) => (
							<button
								key={ id }
								type="button"
								data-active={ id === screen ? '1' : '0' }
								aria-current={ id === screen ? 'page' : undefined }
								className={ id === screen ? 'is-active' : '' }
								onClick={ () => setScreen( id ) }
							>
								{ label }
							</button>
						) ) }
					</nav>
					<div className="shaped-cart-admin__header-actions">
						<button type="button" className="shaped-cart-save-btn" disabled={ ! dirty || saving } onClick={ save }>
							{ saving ? __( 'Saving…', 'reno-cart' ) : __( 'Save changes', 'reno-cart' ) }
						</button>
						{ hasPreview && (
							<button
								type="button"
								className={ 'shaped-cart-admin__icon-btn' + ( previewOn ? ' is-active' : '' ) }
								aria-label={ previewOn ? __( 'Hide preview', 'reno-cart' ) : __( 'Show preview', 'reno-cart' ) }
								title={ previewOn ? __( 'Hide preview', 'reno-cart' ) : __( 'Show preview', 'reno-cart' ) }
								onClick={ () => setPreviewOn( ! previewOn ) }
							>
								<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
									<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
									<circle cx="12" cy="12" r="3" />
								</svg>
							</button>
						) }
						<HelpMenu />
					</div>
				</div>
			</header>

			<div className="shaped-cart-admin__body">
				<main className={ 'shaped-cart-admin__main' + ( showPreview ? ' has-preview' : '' ) }>
					<div className="shaped-cart-admin__title-row">
						<h1>{ SCREEN_TITLES[ screen ] }</h1>
					</div>

					{ 'cart' === screen && (
						<SideCartScreen
							values={ values }
							defaults={ defaults }
							set={ set }
							setMany={ setMany }
							icons={ icons }
							pages={ pages }
							devices={ devices }
							menus={ menus }
							cartStep={ cartStep }
							setCartStep={ setCartStep }
							notify={ setToast }
						/>
					) }
					{ 'upsells' === screen && <UpsellsScreen values={ values } defaults={ defaults } set={ set } /> }
					{ 'settings' === screen && (
						<SettingsScreen values={ values } set={ set } onReset={ reset } />
					) }
				</main>

				{ showPreview && (
					<Preview
						values={ values }
						icons={ icons }
						// Upsells show inside the drawer, never on the triggers.
						cartStep={ 'upsells' === screen ? 'drawer' : cartStep }
						device={ previewDevice }
						setDevice={ setPreviewDevice }
						pvState={ pvState }
						setPvState={ setPvState }
					/>
				) }
			</div>

			{ resetOpen && (
				<ConfirmDialog
					title={ __( 'Reset all ShapedCart settings?', 'reno-cart' ) }
					text={ __( 'Every setting returns to its default. This cannot be undone.', 'reno-cart' ) }
					confirmLabel={ __( 'Yes, reset everything', 'reno-cart' ) }
					busyLabel={ __( 'Resetting…', 'reno-cart' ) }
					busy={ resetBusy }
					error={ resetError }
					onConfirm={ doReset }
					onCancel={ () => setResetOpen( false ) }
					returnFocus={ resetOpener.current }
				/>
			) }
			{ toast && <div className="shaped-cart-admin__toast" role="status">{ toast }</div> }
		</div>
	);
}
