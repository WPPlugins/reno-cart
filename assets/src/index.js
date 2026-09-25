/**
 * Admin app entry point — mounts the React SPA into #shaped-cart-app.
 */
import { createRoot, render } from '@wordpress/element';
import App from './app';
import './style.css';

const el = document.getElementById( 'shaped-cart-app' );

if ( el ) {
	if ( typeof createRoot === 'function' ) {
		createRoot( el ).render( <App /> );
	} else {
		render( <App />, el );
	}
}
