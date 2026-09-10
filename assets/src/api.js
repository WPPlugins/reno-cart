/**
 * REST client for the RenoCart admin app.
 */
import apiFetch from '@wordpress/api-fetch';

const cfg = window.renoCartAdmin || {};

if ( cfg.nonce ) {
	apiFetch.use( apiFetch.createNonceMiddleware( cfg.nonce ) );
}

const ROOT = ( cfg.restRoot || '/wp-json/reno-cart/v1/' ).replace( /\/$/, '' );

function call( path, opts = {} ) {
	return apiFetch( { url: ROOT + path, ...opts } );
}

export const admin = cfg;

export const api = {
	getSettings: () => call( '/settings' ),
	saveSettings: ( values ) => call( '/settings', { method: 'POST', data: values } ),
	resetSettings: () => call( '/settings/reset', { method: 'POST' } ),
	listMenus: () => call( '/menus' ),
};
