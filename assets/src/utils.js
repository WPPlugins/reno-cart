/**
 * Shared helpers for CSS-dimension-valued settings (e.g. "440px", "50%",
 * "0.5em") — used by both the admin form controls and the live preview.
 */

const DIMENSION_RE = /^(-?\d+(?:\.\d+)?)(px|%|em|rem)$/;

/**
 * Split a dimension string into its numeric value and unit.
 *
 * @param {string} raw          e.g. "440px".
 * @param {string} fallbackUnit Unit to assume if `raw` has none/is invalid.
 * @return {{value: number, unit: string}}
 */
export function parseDimension( raw, fallbackUnit = 'px' ) {
	const match = DIMENSION_RE.exec( String( raw == null ? '' : raw ).trim() );
	if ( ! match ) {
		return { value: parseFloat( raw ) || 0, unit: fallbackUnit };
	}
	return { value: parseFloat( match[ 1 ] ), unit: match[ 2 ] };
}

/**
 * Combine a numeric value and unit back into a dimension string.
 *
 * @param {number} value Numeric value.
 * @param {string} unit  Unit, e.g. "px".
 * @return {string}
 */
export function formatDimension( value, unit ) {
	return String( value ) + unit;
}

/* ------------------------------------------------------------------ */
/* Color helpers — hex ⟷ RGB ⟷ HSV, and an optional alpha channel      */
/* (stored as an 8-digit #RRGGBBAA hex, same encoding the source       */
/* design uses).                                                       */
/* ------------------------------------------------------------------ */

/**
 * Split a color into its opaque 6-digit hex and 0–1 alpha, reading the
 * optional 7th/8th hex digits as an alpha channel.
 *
 * @param {string} raw e.g. "#4f46e5" or "#4f46e5cc".
 * @return {{hex: string, alpha: number}}
 */
export function parseHexAlpha( raw ) {
	const match = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec( String( raw || '' ).trim() );
	if ( ! match ) {
		return { hex: '#000000', alpha: 1 };
	}
	const alpha = match[ 2 ] ? Math.round( ( parseInt( match[ 2 ], 16 ) / 255 ) * 100 ) / 100 : 1;
	return { hex: '#' + match[ 1 ].toLowerCase(), alpha };
}

/**
 * Recombine an opaque hex and alpha back into storage form — plain 6-digit
 * hex when fully opaque, 8-digit with an alpha suffix otherwise.
 *
 * @param {string} hex   6-digit hex, e.g. "#4f46e5".
 * @param {number} alpha 0–1.
 * @return {string}
 */
export function combineHexAlpha( hex, alpha ) {
	if ( alpha >= 1 ) {
		return hex;
	}
	const a = Math.round( Math.max( 0, Math.min( 1, alpha ) ) * 255 );
	return hex + ( '0' + a.toString( 16 ) ).slice( -2 );
}

/**
 * @param {string} hex 3 or 6-digit hex.
 * @return {{r: number, g: number, b: number}}
 */
export function hexToRgb( hex ) {
	let h = String( hex || '' ).replace( '#', '' );
	if ( 3 === h.length ) {
		h = h.split( '' ).map( ( c ) => c + c ).join( '' );
	}
	const num = parseInt( h, 16 ) || 0;
	return { r: ( num >> 16 ) & 255, g: ( num >> 8 ) & 255, b: num & 255 };
}

/**
 * @param {number} r 0–255.
 * @param {number} g 0–255.
 * @param {number} b 0–255.
 * @return {{h: number, s: number, v: number}} h in 0–360, s/v in 0–1.
 */
export function rgbToHsv( r, g, b ) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max( rn, gn, bn );
	const min = Math.min( rn, gn, bn );
	const d = max - min;
	let h = 0;
	if ( d !== 0 ) {
		if ( max === rn ) {
			h = ( ( gn - bn ) / d ) % 6;
		} else if ( max === gn ) {
			h = ( bn - rn ) / d + 2;
		} else {
			h = ( rn - gn ) / d + 4;
		}
		h *= 60;
		if ( h < 0 ) {
			h += 360;
		}
	}
	return { h, s: 0 === max ? 0 : d / max, v: max };
}

/**
 * @param {number} h 0–360.
 * @param {number} s 0–1.
 * @param {number} v 0–1.
 * @return {string} 6-digit hex.
 */
export function hsvToHex( h, s, v ) {
	const c = v * s;
	const x = c * ( 1 - Math.abs( ( ( h / 60 ) % 2 ) - 1 ) );
	const m = v - c;
	let r = 0;
	let g = 0;
	let b = 0;
	if ( h < 60 ) {
		r = c; g = x; b = 0;
	} else if ( h < 120 ) {
		r = x; g = c; b = 0;
	} else if ( h < 180 ) {
		r = 0; g = c; b = x;
	} else if ( h < 240 ) {
		r = 0; g = x; b = c;
	} else if ( h < 300 ) {
		r = x; g = 0; b = c;
	} else {
		r = c; g = 0; b = x;
	}
	const toHex = ( n ) => ( '0' + Math.round( ( n + m ) * 255 ).toString( 16 ) ).slice( -2 );
	return '#' + toHex( r ) + toHex( g ) + toHex( b );
}

/**
 * Cut a product name to a number of words and add "…", as the storefront
 * does (trimWords() in drawer.js, Drawer_Renderer::trim_words()).
 *
 * @param {string} text  Name.
 * @param {number} limit Words to keep; 0 keeps the whole name.
 * @return {string} The name as given when it has `limit` words or fewer.
 */
export function trimWords( text, limit ) {
	const max = parseInt( limit, 10 ) || 0;
	const words = String( text ).trim().split( /\s+/ );
	if ( max < 1 || words.length <= max ) {
		return text;
	}
	return words.slice( 0, max ).join( ' ' ) + '\u2026';
}
