/**
 * Admin app entry point — mounts the React SPA into #reno-cart-app.
 */
import { createRoot, render } from '@wordpress/element';
import App from './app';
import './style.css';

const el = document.getElementById( 'reno-cart-app' );

if ( el ) {
	if ( typeof createRoot === 'function' ) {
		createRoot( el ).render( <App /> );
	} else {
		render( <App />, el );
	}
}
