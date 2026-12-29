/**
 * Data shared by the settings screens, the preview and the tests: the Cart
 * Style presets, and the item layout, quantity style and floating cart style
 * lists. One source, so the pickers, the preview and the saved values can't
 * drift apart.
 *
 * No imports and no translated text (labels live with the components), so
 * tests/e2e can require this file too.
 */

/**
 * Cart Style presets: the setting values picking a style writes, in one
 * update (UPDATE-PLAN-1.0.0.md §3, cartStyles() in the design). Classic is
 * the default look.
 *
 * @type {Object<string, Object<string, string>>}
 */
export const CART_STYLES = {
	classic: {
		cartBg: '#ffffff',
		cartTextColor: '#141618',
		cartTextMuted: '#8c8f94',
		cartBorder: '#eef0f2',
		cartFieldBorder: '#e3e5e8',
		cartBtnBg: '#1f7a5a',
		cartBtnColor: '#ffffff',
		cartBtn2Bg: '#ffffff',
		cartBtn2Color: '#141618',
		regularColor: '#d94f2b',
		cartSaveColor: '#2f8f4e',
		stockColor: '#8c3a1f',
		stockBg: '#fdf0e8',
		cartBtnRadius: '8px',
		cartHdrBg: '#ffffff',
		cartHdrText: '#141618',
		cartItemBg: '#ffffff',
		freeShippingBg: '#ffffff',
		freeShippingFill: '#4a9d5b',
		freeShippingTrack: '#dddddd',
	},
	midnight: {
		cartBg: '#0f172a',
		cartTextColor: '#f1f5f9',
		cartTextMuted: '#94a3b8',
		cartBorder: '#1e293b',
		cartFieldBorder: '#334155',
		cartBtnBg: '#4f46e5',
		cartBtnColor: '#ffffff',
		cartBtn2Bg: '#111827',
		cartBtn2Color: '#f1f5f9',
		regularColor: '#f87171',
		cartSaveColor: '#4ade80',
		stockColor: '#fcd9a8',
		stockBg: '#3a2a15',
		cartBtnRadius: '10px',
		cartHdrBg: '#0f172a',
		cartHdrText: '#f1f5f9',
		cartItemBg: '#0f172a',
		freeShippingBg: '#0f172a',
		freeShippingFill: '#818cf8',
		freeShippingTrack: '#334155',
	},
	neo: {
		cartBg: '#fffbea',
		cartTextColor: '#111111',
		cartTextMuted: '#4b4b4b',
		cartBorder: '#111111',
		cartFieldBorder: '#111111',
		cartBtnBg: '#ff6b9d',
		cartBtnColor: '#111111',
		cartBtn2Bg: '#ffffff',
		cartBtn2Color: '#111111',
		regularColor: '#111111',
		cartSaveColor: '#166534',
		stockColor: '#111111',
		stockBg: '#a3e635',
		cartBtnRadius: '10px',
		cartHdrBg: '#a3e635',
		cartHdrText: '#111111',
		cartItemBg: '#ffffff',
		freeShippingBg: '#fffbea',
		freeShippingFill: '#111111',
		freeShippingTrack: '#ffd6e5',
	},
};

/**
 * What a style sets besides its colors. Neo-brutal is built around the Card
 * item layout at the default image size.
 *
 * @type {Object<string, Object<string, string|number>>}
 */
const CART_STYLE_EXTRAS = {
	neo: { prodLayout: 'cards', prodImgSize: 56 },
};

/**
 * The settings patch for picking a style, or with colorsOnly for "Reset to
 * style colors", which keeps the item layout and image size the merchant
 * picked after the style (Neo-brutal's extras apply only when it's picked).
 *
 * @param {string}  id                 Style id (a CART_STYLES key).
 * @param {Object}  options            Options.
 * @param {boolean} options.colorsOnly Leave out the style's non-color extras.
 * @return {Object} Values to merge into the settings.
 */
export function applyCartStyle( id, options = {} ) {
	const { colorsOnly = false } = options;
	const key = CART_STYLES[ id ] ? id : 'classic';
	return {
		cartStyle: key,
		...CART_STYLES[ key ],
		...( colorsOnly ? {} : CART_STYLE_EXTRAS[ key ] || {} ),
	};
}

/**
 * Whether any preset value differs from the active style's preset, which
 * shows the "Some colors differ from this style" line. Colors compare
 * case-insensitively: the sanitizer keeps a hex value's case as typed.
 *
 * @param {Object} values Settings.
 * @return {boolean} True when the line should show.
 */
export function cartStyleDiffers( values ) {
	const preset = CART_STYLES[ values.cartStyle ] || CART_STYLES.classic;
	return Object.keys( preset ).some(
		( key ) =>
			String( values[ key ] ).toLowerCase() !==
			preset[ key ].toLowerCase()
	);
}

/**
 * What each color's reset icon goes back to: the picked cart style's and
 * floating cart style's own color, or the schema default where a style sets
 * none.
 *
 * @param {Object} values   Current settings.
 * @param {Object} defaults Schema defaults.
 * @return {Object} Setting key => value.
 */
export function colorDefaults( values, defaults ) {
	return {
		...defaults,
		...( CART_STYLES[ values.cartStyle ] || CART_STYLES.classic ),
		// Width 0, so Product stack's own border color is included.
		...bubbleStyleDefaults( values.bubbleStyle, {
			...values,
			bubbleBorderWidth: 0,
		} ),
	};
}

/**
 * The item layouts (prodLayout), in picker order. Their names are
 * translated where the picker shows them.
 */
export const LAYOUTS = [
	'classic',
	'cards',
	'large',
	'equation',
	'qtybadge',
	'side',
	'editorial',
];

/**
 * The settings picking an item layout writes: the layout, and the image
 * size that suits it (96px for Editorial, 56px for the rest).
 *
 * @param {string} id Layout id; an unknown one means Classic.
 * @return {Object} Settings patch.
 */
export function applyLayout( id ) {
	const layout = LAYOUTS.includes( id ) ? id : 'classic';
	return {
		prodLayout: layout,
		prodImgSize: 'editorial' === layout ? 96 : 56,
	};
}

/**
 * The quantity styles (qtyStyle), in picker order. Their names are
 * translated where the picker shows them.
 */
export const QTY_STYLES = [
	'bordered',
	'pill',
	'round',
	'accent',
	'dropdown',
	'square',
	'badge',
];

/**
 * The floating cart styles (bubbleStyle), in picker order. Their names are
 * translated where the picker shows them.
 */
export const BUBBLE_STYLES = [
	'circle',
	'pill',
	'tab',
	'card',
	'stack',
	'capsule',
];

/**
 * The settings picking a floating cart style writes (fcDefaults() in the
 * design): the style; the cart total for the styles built around it; the
 * colors of the styles with their own surface (Card's total text takes the
 * button color); a light border for Product stack unless one is set; and a
 * middle position for Side tab, which only sits on an edge.
 *
 * @param {string} id     Style id; an unknown one means Classic circle.
 * @param {Object} values Current settings.
 * @return {Object} Settings patch.
 */
export function bubbleStyleDefaults( id, values ) {
	const style = BUBBLE_STYLES.includes( id ) ? id : 'circle';
	const patch = { bubbleStyle: style };

	if ( [ 'pill', 'capsule', 'card' ].includes( style ) ) {
		patch.bubbleShowTotal = true;
	}
	if ( 'card' === style ) {
		Object.assign( patch, {
			bubbleSurface: '#ffffff',
			bubbleSurfaceText: values.bubbleColor,
			bubbleOffsetX: '16px',
			bubbleRadius: '20px',
		} );
	}
	if ( 'stack' === style ) {
		Object.assign( patch, {
			bubbleSurface: '#ffffff',
			bubbleSurfaceText: '#141618',
		} );
		if ( ! ( Number( values.bubbleBorderWidth ) > 0 ) ) {
			Object.assign( patch, {
				bubbleBorderWidth: 1,
				bubbleBorderColor: '#dcdcde',
			} );
		}
	}
	if ( 'capsule' === style ) {
		Object.assign( patch, {
			bubbleSurface: '#141618',
			bubbleSurfaceText: '#ffffff',
		} );
	}
	if (
		'tab' === style &&
		! [ 'mr', 'ml' ].includes( values.bubblePosition )
	) {
		patch.bubblePosition = 'bl' === values.bubblePosition ? 'ml' : 'mr';
	}

	return patch;
}
