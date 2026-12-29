/**
 * Small, reusable form field components shared by every ShapedCart admin
 * screen. Each is a plain controlled input — the screens own all state.
 * Visual language (grid layout, tooltip help, radio-default segmented
 * fields, swatch+hex color fields, etc.) matches the source design system.
 */
import { useState, useRef, useEffect } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import {
	parseDimension,
	formatDimension,
	parseHexAlpha,
	combineHexAlpha,
	hexToRgb,
	rgbToHsv,
	hsvToHex,
} from '../utils';

/**
 * A short hover/focus tooltip, used for the "help" text next to a label.
 */
function Tip( { text } ) {
	if ( ! text ) {
		return null;
	}
	return (
		<span className="shaped-cart-tip" tabIndex={ 0 } aria-label={ text }>
			<span className="shaped-cart-tip__ico">i</span>
			<span className="shaped-cart-tip__bubble">{ text }</span>
		</span>
	);
}

/**
 * One label + control row, laid out on the shared two-column grid.
 */
export function Row( { label, help, warn, desc, toggleRow, top, devices, children } ) {
	const classes = [ 'shaped-cart-row' ];
	if ( toggleRow ) {
		classes.push( 'is-toggle-row' );
	}
	if ( top || desc ) {
		classes.push( 'is-top' );
	}
	return (
		<div className={ classes.join( ' ' ) }>
			<div className="shaped-cart-row__label">
				<span className="shaped-cart-row__label-text">{ label }</span>
				{ devices }
				<Tip text={ help } />
			</div>
			<div className="shaped-cart-row__control">
				{ children }
				{ desc && <p className="shaped-cart-row__desc">{ desc }</p> }
				{ warn && <p className="shaped-cart-row__warn">{ warn }</p> }
			</div>
		</div>
	);
}

export function Toggle( { label, help, checked, onChange } ) {
	return (
		<Row label={ label } help={ help } toggleRow>
			<span
				role="switch"
				tabIndex={ 0 }
				aria-checked={ checked }
				aria-label={ label }
				className={ 'shaped-cart-switch' + ( checked ? ' is-on' : '' ) }
				onClick={ () => onChange( ! checked ) }
				onKeyDown={ ( e ) => {
					if ( 'Enter' === e.key || ' ' === e.key ) {
						e.preventDefault();
						onChange( ! checked );
					}
				} }
			>
				<span className="shaped-cart-switch__knob" />
			</span>
		</Row>
	);
}

export function Text( { label, help, value, onChange, placeholder, type = 'text', desc, warn } ) {
	return (
		<Row label={ label } help={ help } desc={ desc } warn={ warn }>
			<input
				type={ type }
				className="shaped-cart-input"
				value={ value || '' }
				placeholder={ placeholder }
				onChange={ ( e ) => onChange( e.target.value ) }
			/>
		</Row>
	);
}

/**
 * A number input whose stored value is a real CSS dimension string
 * (e.g. "440px", "50%") — the unit <select> actually changes what's saved,
 * not just a cosmetic label.
 */
function DimensionInput( { value, onChange, units, min, max } ) {
	const parsed = parseDimension( value, units[ 0 ] );
	return (
		<div className="shaped-cart-number">
			<input
				type="number"
				value={ parsed.value }
				min={ min }
				max={ max }
				onChange={ ( e ) => onChange( formatDimension( parseFloat( e.target.value ) || 0, parsed.unit ) ) }
			/>
			<select
				className="shaped-cart-number__unit shaped-cart-number__unit-select"
				value={ parsed.unit }
				aria-label="Unit"
				onChange={ ( e ) => onChange( formatDimension( parsed.value, e.target.value ) ) }
			>
				{ units.map( ( u ) => (
					<option key={ u } value={ u }>{ u }</option>
				) ) }
			</select>
		</div>
	);
}

export function NumberField( { label, help, value, onChange, unit, units, min, max, warn } ) {
	const list = units || ( unit ? [ unit ] : [] );

	if ( list.length > 1 ) {
		return (
			<Row label={ label } help={ help } warn={ warn }>
				<DimensionInput value={ value } onChange={ onChange } units={ list } min={ min } max={ max } />
			</Row>
		);
	}

	return (
		<Row label={ label } help={ help } warn={ warn }>
			<div className="shaped-cart-number">
				<input
					type="number"
					value={ value }
					min={ min }
					max={ max }
					onChange={ ( e ) => onChange( parseInt( e.target.value, 10 ) || 0 ) }
				/>
				{ unit && <span className="shaped-cart-number__unit">{ unit }</span> }
			</div>
		</Row>
	);
}

const DEVICE_DEFS = [
	[ 'desktop', __( 'Desktop', 'reno-cart' ), <><rect x="2.5" y="4" width="19" height="12.5" rx="1.6" /><path d="M8.5 20.5h7M12 16.5v4" /></> ],
	[ 'tablet', __( 'Tablet', 'reno-cart' ), <><rect x="4.5" y="2.5" width="15" height="19" rx="2" /><path d="M10.8 18.8h2.4" /></> ],
	[ 'mobile', __( 'Mobile', 'reno-cart' ), <><rect x="6.5" y="2.5" width="11" height="19" rx="2.2" /><path d="M10.8 18.6h2.4" /></> ],
];

function DeviceIcon( { shape } ) {
	return (
		<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
			{ shape }
		</svg>
	);
}

/**
 * Small breakpoint switcher (desktop/tablet/mobile) shown next to a field's
 * label — hovering/focusing reveals the other two choices, matching the
 * source design's device-switcher control.
 */
export function DeviceSwitch( { device, onChange } ) {
	const current = DEVICE_DEFS.find( ( d ) => d[ 0 ] === device ) || DEVICE_DEFS[ 0 ];
	return (
		<span className="shaped-cart-dev">
			<button type="button" className="shaped-cart-dev__current" title={ current[ 1 ] } aria-label={ __( 'Breakpoint:', 'reno-cart' ) + ' ' + current[ 1 ] }>
				<DeviceIcon shape={ current[ 2 ] } />
			</button>
			<span className="shaped-cart-dev__menu">
				{ DEVICE_DEFS.map( ( [ id, title, shape ] ) => (
					<button
						key={ id }
						type="button"
						className={ 'shaped-cart-dev__menu-btn' + ( id === device ? ' is-active' : '' ) }
						title={ title }
						aria-label={ title }
						onClick={ () => onChange( id ) }
					>
						<DeviceIcon shape={ shape } />
					</button>
				) ) }
			</span>
		</span>
	);
}

/**
 * One "Cart Width"-style row that edits a different underlying value per
 * breakpoint, switched with the small device-switcher next to the label —
 * matching the source design's `respnum()` control instead of three
 * separate desktop/tablet/mobile rows.
 */
export function ResponsiveNumberField( { label, help, keys, values, set, unit, units, min, max } ) {
	const [ device, setDevice ] = useState( 'desktop' );
	const list = units || ( unit ? [ unit ] : [] );
	const key = keys[ device ];
	const devices = <DeviceSwitch device={ device } onChange={ setDevice } />;

	if ( list.length > 1 ) {
		return (
			<Row label={ label } help={ help } devices={ devices }>
				<DimensionInput value={ values[ key ] } onChange={ ( val ) => set( key, val ) } units={ list } min={ min } max={ max } />
			</Row>
		);
	}

	return (
		<Row label={ label } help={ help } devices={ devices }>
			<div className="shaped-cart-number">
				<input
					type="number"
					value={ values[ key ] }
					min={ min }
					max={ max }
					onChange={ ( e ) => set( key, parseInt( e.target.value, 10 ) || 0 ) }
				/>
				{ unit && <span className="shaped-cart-number__unit">{ unit }</span> }
			</div>
		</Row>
	);
}

/**
 * Offset X/Y pair — each side tracks its own value AND its own unit
 * independently (X can be in px while Y is in %), matching the source
 * design's `pair()` control.
 */
export function PairField( { label, help, valueX, valueY, onChangeX, onChangeY, unit, units } ) {
	const list = units || ( unit ? [ unit ] : [] );
	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-pair">
				{ [
					{ tag: 'Offset X', value: valueX, onChange: onChangeX },
					{ tag: 'Offset Y', value: valueY, onChange: onChangeY },
				].map( ( p ) => (
					<div key={ p.tag } className="shaped-cart-pair__field">
						<span className="shaped-cart-pair__tag">{ p.tag }</span>
						{ list.length > 1 ? (
							<DimensionInput value={ p.value } onChange={ p.onChange } units={ list } />
						) : (
							<div className="shaped-cart-number">
								<input
									type="number"
									value={ p.value }
									onChange={ ( e ) => p.onChange( parseInt( e.target.value, 10 ) || 0 ) }
								/>
								{ unit && <span className="shaped-cart-number__unit">{ unit }</span> }
							</div>
						) }
					</div>
				) ) }
			</div>
		</Row>
	);
}

export function Select( { label, help, value, onChange, options } ) {
	return (
		<Row label={ label } help={ help }>
			<select className="shaped-cart-select" value={ value } onChange={ ( e ) => onChange( e.target.value ) }>
				{ options.map( ( opt ) => (
					<option key={ opt.value } value={ opt.value }>
						{ opt.label }
					</option>
				) ) }
			</select>
		</Row>
	);
}

/**
 * Radio-button group — the design's default style for a small set of
 * mutually-exclusive options (segmented pill buttons are the alternate,
 * less-used style — see `Segmented` below).
 */
export function RadioGroup( { label, help, value, onChange, options, name } ) {
	const groupName = 'rc-' + ( name || label );
	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-radios">
				{ options.map( ( opt ) => (
					<label key={ opt.value }>
						<input
							type="radio"
							name={ groupName }
							checked={ value === opt.value }
							onChange={ () => onChange( opt.value ) }
						/>
						<span>{ opt.label }</span>
					</label>
				) ) }
			</div>
		</Row>
	);
}

export function Segmented( { label, help, value, onChange, options } ) {
	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-segmented">
				{ options.map( ( opt ) => (
					<button
						key={ opt.value }
						type="button"
						className={ 'shaped-cart-segmented__btn' + ( value === opt.value ? ' is-active' : '' ) }
						onClick={ () => onChange( opt.value ) }
					>
						{ opt.label }
					</button>
				) ) }
			</div>
		</Row>
	);
}

const SAVED_SWATCHES = [ '#1f7a5a', '#1d2327', '#4f46e5', '#d94f2b', '#e8d44d', '#2563eb', '#c026d3', '#ea580c' ];

const CHECKER_BG =
	'linear-gradient(45deg,#d6d8db 25%,transparent 25%,transparent 75%,#d6d8db 75%), ' +
	'linear-gradient(45deg,#d6d8db 25%,transparent 25%,transparent 75%,#d6d8db 75%)';
// Every usage stacks 3 background layers: a color/gradient layer on top of
// CHECKER_BG's own 2 checker layers. backgroundSize/backgroundPosition must
// list one entry per layer — a single "8px 8px" would cycle onto the color
// layer too, tiling it into an 8px-repeating strip instead of spanning the
// full element (this was a real bug: the alpha slider's fade rendered as a
// broken repeating stripe with no visible gradient).
const CHECKER_STYLE = {
	backgroundSize: '100% 100%, 8px 8px, 8px 8px',
	backgroundPosition: '0 0, 0 0, 4px 4px',
};

/**
 * Turn a pointerdown on a gradient strip/square into a drag that reports
 * the pointer's position as 0–1 fractions of the element's own box, for as
 * long as the button stays down — used for the SV square and the hue/alpha
 * sliders below.
 *
 * @param {Function} onMove Called with (x, y) each time the pointer moves.
 * @return {Function} A pointerdown handler.
 */
function useDragFraction( onMove ) {
	return ( downEvent ) => {
		downEvent.preventDefault();
		const rect = downEvent.currentTarget.getBoundingClientRect();
		const report = ( e ) => {
			const x = Math.max( 0, Math.min( 1, ( e.clientX - rect.left ) / rect.width ) );
			const y = Math.max( 0, Math.min( 1, ( e.clientY - rect.top ) / rect.height ) );
			onMove( x, y );
		};
		report( downEvent );
		const onPointerMove = ( e ) => report( e );
		const onPointerUp = () => {
			window.removeEventListener( 'pointermove', onPointerMove );
			window.removeEventListener( 'pointerup', onPointerUp );
		};
		window.addEventListener( 'pointermove', onPointerMove );
		window.addEventListener( 'pointerup', onPointerUp );
	};
}

/**
 * The SV square + hue slider + alpha slider + saved-swatches popover,
 * matching the source design's custom color picker.
 */
function ColorPickerPopover( { hex, alpha, onPick } ) {
	const rgb = hexToRgb( hex );
	const hsv = rgbToHsv( rgb.r, rgb.g, rgb.b );
	const hueHex = hsvToHex( hsv.h, 1, 1 );

	const dragSv = useDragFraction( ( x, y ) => onPick( hsvToHex( hsv.h, x, 1 - y ), alpha ) );
	const dragHue = useDragFraction( ( x ) => onPick( hsvToHex( x * 360, hsv.s, hsv.v ), alpha ) );
	const dragAlpha = useDragFraction( ( x ) => onPick( hex, Math.round( x * 100 ) / 100 ) );

	return (
		<div className="shaped-cart-colorpop">
			<div
				className="shaped-cart-colorpop__sv"
				onPointerDown={ dragSv }
				style={ { background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${ hueHex })` } }
			>
				<span className="shaped-cart-colorpop__sv-dot" style={ { left: ( hsv.s * 100 ) + '%', top: ( ( 1 - hsv.v ) * 100 ) + '%', background: hex } } />
			</div>
			<div className="shaped-cart-colorpop__hue" onPointerDown={ dragHue }>
				<span className="shaped-cart-colorpop__hue-dot" style={ { left: ( hsv.h / 360 * 100 ) + '%', background: hueHex } } />
			</div>
			<div className="shaped-cart-colorpop__alpha-row">
				<div
					className="shaped-cart-colorpop__alpha"
					onPointerDown={ dragAlpha }
					style={ { backgroundImage: `linear-gradient(to right, ${ hex }00, ${ hex }), ${ CHECKER_BG }`, ...CHECKER_STYLE } }
				>
					<span className="shaped-cart-colorpop__alpha-dot" style={ { left: ( alpha * 100 ) + '%', background: hex } } />
				</div>
				<span className="shaped-cart-colorpop__alpha-label">{ Math.round( alpha * 100 ) }%</span>
			</div>
			<div className="shaped-cart-colorpop__swatches">
				{ SAVED_SWATCHES.map( ( c ) => (
					<button
						key={ c }
						type="button"
						title={ c }
						aria-label={ c }
						className="shaped-cart-colorpop__swatch"
						style={ {
							background: c,
							boxShadow: c.toLowerCase() === hex.toLowerCase()
								? 'inset 0 0 0 1px rgba(0,0,0,.10), 0 0 0 2px #fff, 0 0 0 3.5px #1d2327'
								: 'inset 0 0 0 1px rgba(0,0,0,.14)',
						} }
						onClick={ () => onPick( c, alpha ) }
					/>
				) ) }
			</div>
		</div>
	);
}

/**
 * @param {Object}   props
 * @param {string}   props.label
 * @param {string}   props.help
 * @param {string}   props.value
 * @param {Function} props.onChange
 * @param {string}   props.resetTo  The color the reset icon restores; the icon
 *                                  shows while the value differs from it.
 */
export function Color( { label, help, value, onChange, resetTo } ) {
	const [ open, setOpen ] = useState( false );
	const wrapRef = useRef( null );
	const { hex, alpha } = parseHexAlpha( value );
	const canReset = !! resetTo && String( value ).toLowerCase() !== String( resetTo ).toLowerCase();

	useEffect( () => {
		if ( ! open ) {
			return;
		}
		function onDocPointerDown( e ) {
			if ( wrapRef.current && ! wrapRef.current.contains( e.target ) ) {
				setOpen( false );
			}
		}
		function onKeyDown( e ) {
			if ( 'Escape' === e.key ) {
				setOpen( false );
			}
		}
		document.addEventListener( 'pointerdown', onDocPointerDown );
		document.addEventListener( 'keydown', onKeyDown );
		return () => {
			document.removeEventListener( 'pointerdown', onDocPointerDown );
			document.removeEventListener( 'keydown', onKeyDown );
		};
	}, [ open ] );

	function pick( newHex, newAlpha ) {
		onChange( combineHexAlpha( newHex, newAlpha ) );
	}

	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-color" ref={ wrapRef }>
				<button
					type="button"
					className="shaped-cart-color__swatch"
					aria-label={ 'Choose ' + label }
					style={ { backgroundImage: `linear-gradient(${ value || hex }, ${ value || hex }), ${ CHECKER_BG }`, ...CHECKER_STYLE } }
					onClick={ () => setOpen( ! open ) }
				/>
				<input
					type="text"
					className="shaped-cart-color__hex"
					value={ ( value || '' ).toUpperCase() }
					aria-label={ label + ' hex' }
					onChange={ ( e ) => onChange( e.target.value ) }
				/>
				{ canReset && (
					<button
						type="button"
						className="shaped-cart-color__reset"
						title={ __( 'Reset to default', 'reno-cart' ) }
						/* translators: %s: color setting name, e.g. Accent. */
						aria-label={ sprintf( __( 'Reset %s to default', 'reno-cart' ), label ) }
						onClick={ () => onChange( resetTo ) }
					>
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
							<path d="M3 12a9 9 0 1 0 3-6.7" />
							<path d="M3 4v5h5" />
						</svg>
					</button>
				) }
				{ open && <ColorPickerPopover hex={ hex } alpha={ alpha } onPick={ pick } /> }
			</div>
		</Row>
	);
}

export function MultiSelect( { label, help, value, onChange, options } ) {
	const [ open, setOpen ] = useState( false );
	const wrapRef = useRef( null );
	const caretRef = useRef( null );
	const list = value || [];

	function toggleValue( v ) {
		onChange( list.includes( v ) ? list.filter( ( x ) => x !== v ) : [ ...list, v ] );
	}

	useEffect( () => {
		if ( ! open ) {
			return;
		}
		function onDocPointerDown( e ) {
			if ( wrapRef.current && ! wrapRef.current.contains( e.target ) ) {
				setOpen( false );
			}
		}
		function onKeyDown( e ) {
			if ( 'Escape' === e.key ) {
				if ( wrapRef.current.contains( e.target ) ) {
					caretRef.current.focus();
				}
				setOpen( false );
			}
		}
		document.addEventListener( 'pointerdown', onDocPointerDown );
		document.addEventListener( 'keydown', onKeyDown );
		return () => {
			document.removeEventListener( 'pointerdown', onDocPointerDown );
			document.removeEventListener( 'keydown', onKeyDown );
		};
	}, [ open ] );

	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-multi" ref={ wrapRef }>
				{ /* A click anywhere opens it; the caret button is the keyboard way. */ }
				<div
					role="presentation"
					className={ 'shaped-cart-multi__field' + ( open ? ' is-open' : '' ) }
					onClick={ ( e ) => ! e.target.closest( 'button' ) && setOpen( ! open ) }
				>
					<div className="shaped-cart-multi__tokens">
						{ ! list.length && <span className="shaped-cart-multi__placeholder">{ __( 'Select…', 'reno-cart' ) }</span> }
						{ options
							.filter( ( o ) => list.includes( o.value ) )
							.map( ( o ) => (
								<span key={ o.value } className="shaped-cart-multi__token">
									{ o.label }
									<button
										type="button"
										/* translators: %s: page or device name, e.g. Checkout. */
										aria-label={ sprintf( __( 'Remove %s', 'reno-cart' ), o.label ) }
										onClick={ ( e ) => {
											e.stopPropagation();
											toggleValue( o.value );
										} }
									>
										<svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
											<path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" />
										</svg>
									</button>
								</span>
							) ) }
					</div>
					<button
						ref={ caretRef }
						type="button"
						className={ 'shaped-cart-multi__caret' + ( open ? ' is-open' : '' ) }
						aria-label={ label }
						aria-expanded={ open }
						onClick={ () => setOpen( ! open ) }
					>
						<svg width="12" height="12" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
							<path d="M2 3.75 5 6.75 8 3.75" />
						</svg>
					</button>
				</div>
				{ open && (
					<div className="shaped-cart-multi__panel">
						{ options.map( ( opt ) => {
							const on = list.includes( opt.value );
							return (
								<button
									type="button"
									key={ opt.value }
									className={ 'shaped-cart-multi__option' + ( on ? ' is-on' : '' ) }
									aria-pressed={ on }
									onClick={ () => toggleValue( opt.value ) }
								>
									<span className="shaped-cart-multi__box" aria-hidden="true">{ on ? '✓' : '' }</span>
									{ opt.label }
								</button>
							);
						} ) }
					</div>
				) }
			</div>
		</Row>
	);
}

export function IconPicker( { label, help, value, onChange, icons, allowNone } ) {
	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-icons">
				{ allowNone && (
					<button
						type="button"
						className={ 'shaped-cart-icons__item is-text' + ( 'none' === value ? ' is-active' : '' ) }
						onClick={ () => onChange( 'none' ) }
					>
						{ __( 'None', 'reno-cart' ) }
					</button>
				) }
				{ ( icons || [] ).map( ( icon ) => (
					<button
						key={ icon.value }
						type="button"
						title={ icon.label }
						className={ 'shaped-cart-icons__item' + ( value === icon.value ? ' is-active' : '' ) }
						onClick={ () => onChange( icon.value ) }
						// eslint-disable-next-line react/no-danger -- fixed, server-supplied SVG markup from the plugin's own icon registry, not user input.
						dangerouslySetInnerHTML={ { __html: icon.svg } }
					/>
				) ) }
			</div>
		</Row>
	);
}

/**
 * A picker of thumbnail cards (cart style, and later item layout, quantity
 * style and floating cart style): a radio group, so arrow keys move the
 * choice and only the chosen card is in the tab order. Full width, without a
 * label column, as in the design.
 *
 * @param {Object}   props
 * @param {string}   props.label    Group name for assistive tech.
 * @param {string}   props.value    Chosen value.
 * @param {Function} props.onChange Called with the new value.
 * @param {Array}    props.options  [{ value, label, thumb }], thumb an element.
 */
export function ChoiceCards( { label, value, onChange, options } ) {
	const refs = useRef( [] );
	const chosen = Math.max( 0, options.findIndex( ( o ) => o.value === value ) );

	function onKeyDown( e, i ) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ e.key ];
		let next = null;
		if ( step ) {
			next = ( i + step + options.length ) % options.length;
		} else if ( 'Home' === e.key ) {
			next = 0;
		} else if ( 'End' === e.key ) {
			next = options.length - 1;
		}
		if ( null === next ) {
			return;
		}
		e.preventDefault();
		onChange( options[ next ].value );
		if ( refs.current[ next ] ) {
			refs.current[ next ].focus();
		}
	}

	return (
		<div className="shaped-cart-choices" role="radiogroup" aria-label={ label }>
			{ options.map( ( o, i ) => {
				const on = o.value === value;
				return (
					<button
						key={ o.value }
						ref={ ( el ) => ( refs.current[ i ] = el ) }
						type="button"
						role="radio"
						aria-checked={ on }
						tabIndex={ i === chosen ? 0 : -1 }
						className={ 'shaped-cart-choices__item' + ( on ? ' is-active' : '' ) }
						onClick={ () => ! on && onChange( o.value ) }
						onKeyDown={ ( e ) => onKeyDown( e, i ) }
					>
						<span className="shaped-cart-choices__thumb" aria-hidden="true">{ o.thumb }</span>
						<span className="shaped-cart-choices__name">{ o.label }</span>
					</button>
				);
			} ) }
		</div>
	);
}

export function CodeRow( { label, help, value, notify } ) {
	function copy() {
		try {
			navigator.clipboard.writeText( value );
		} catch ( e ) {
			// Clipboard API unavailable — nothing to fall back to for a read-only shortcode.
		}
		if ( notify ) {
			notify( __( 'Shortcode copied', 'reno-cart' ) );
		}
	}

	return (
		<Row label={ label } help={ help }>
			<div className="shaped-cart-code">
				<code>{ value }</code>
				<button type="button" title={ __( 'Copy shortcode', 'reno-cart' ) } aria-label={ __( 'Copy shortcode', 'reno-cart' ) } onClick={ copy }>
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
						<rect x="9" y="9" width="11" height="11" rx="2" />
						<path d="M6.5 15H5.5A1.5 1.5 0 0 1 4 13.5v-8A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5v1" />
					</svg>
				</button>
			</div>
		</Row>
	);
}

/**
 * A "locked control" row — visible, on, and disabled, with a one-line
 * explanation, for a decision that's deliberate rather than missing.
 */
export function NoteRow( { label, title, body, tag, bad } ) {
	return (
		<Row label={ label }>
			<div className="shaped-cart-note">
				<div className="shaped-cart-note__text">
					<div className="shaped-cart-note__title">{ title }</div>
					<div className="shaped-cart-note__body">{ body }</div>
				</div>
				<span className={ 'shaped-cart-note__tag' + ( bad ? ' is-bad' : ' is-good' ) }>{ tag }</span>
			</div>
		</Row>
	);
}

export function DangerRow( { label, help, actionLabel, onAction } ) {
	return (
		<Row label={ label } help={ help }>
			<button type="button" className="shaped-cart-danger-btn" onClick={ onAction }>
				{ actionLabel }
			</button>
		</Row>
	);
}

export function SectionHead( { title } ) {
	return (
		<div className="shaped-cart-head">
			<span>{ title }</span>
		</div>
	);
}

/**
 * Card wrapper matching the design's white/bordered/shadowed section card,
 * with an optional title+description+enable-toggle head row.
 */
export function Card( { title, desc, hasToggle, on, onToggle, children } ) {
	return (
		<div className="shaped-cart-card">
			{ ( title || desc || hasToggle ) && (
				<div className="shaped-cart-card__head">
					<div className="shaped-cart-card__head-text">
						{ title && <h2 className="shaped-cart-card__title">{ title }</h2> }
						{ desc && <p className="shaped-cart-card__desc">{ desc }</p> }
					</div>
					{ hasToggle && (
						<span
							role="switch"
							tabIndex={ 0 }
							aria-checked={ on }
							aria-label={ title }
							className={ 'shaped-cart-switch' + ( on ? ' is-on' : '' ) }
							onClick={ onToggle }
							onKeyDown={ ( e ) => {
								if ( 'Enter' === e.key || ' ' === e.key ) {
									e.preventDefault();
									onToggle();
								}
							} }
						>
							<span className="shaped-cart-switch__knob" />
						</span>
					) }
				</div>
			) }
			{ ( ! hasToggle || on ) && children }
		</div>
	);
}

export function CardTabs( { tab, setTab, labels = [ 'General', 'Style' ] } ) {
	const ids = [ 'general', 'style' ];
	return (
		<div className="shaped-cart-card-tabs">
			{ ids.map( ( id, i ) => (
				<button key={ id } type="button" className={ tab === id ? 'is-active' : '' } onClick={ () => setTab( id ) }>
					{ labels[ i ] }
				</button>
			) ) }
		</div>
	);
}
