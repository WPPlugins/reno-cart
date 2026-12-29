/**
 * Confirm dialog, as the design draws the reset one. Focus starts on Cancel
 * and stays inside; Esc and a backdrop click cancel unless busy; focus goes
 * back to the button that opened it. Rendered into the body, so it covers
 * the admin bar and menu.
 */
import { createPortal, useEffect, useRef } from '@wordpress/element';
import { __ } from '@wordpress/i18n';

/**
 * @param {Object}   props
 * @param {string}   props.title        Dialog title.
 * @param {string}   props.text         What confirming does.
 * @param {string}   props.confirmLabel Confirm button label.
 * @param {string}   props.busyLabel    Confirm button label while busy.
 * @param {boolean}  props.busy         The request is running.
 * @param {string}   props.error        Shown when the request failed.
 * @param {Function} props.onConfirm    Confirm handler.
 * @param {Function} props.onCancel     Cancel handler.
 * @param {Element}  props.returnFocus  Gets focus back on close (Safari
 *                                      doesn't focus a clicked button).
 * @return {Element} The dialog.
 */
export default function ConfirmDialog( {
	title,
	text,
	confirmLabel,
	busyLabel,
	busy,
	error,
	onConfirm,
	onCancel,
	returnFocus,
} ) {
	const boxRef = useRef( null );
	const cancelRef = useRef( null );

	useEffect( () => {
		const opener =
			returnFocus || boxRef.current.ownerDocument.activeElement;
		cancelRef.current.focus();
		return () => opener && opener.focus && opener.focus();
	}, [] ); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open.

	// Disabled buttons lose focus: keep it on the dialog, then back on Cancel.
	useEffect( () => {
		if ( busy ) {
			boxRef.current.focus();
		} else if ( error ) {
			cancelRef.current.focus();
		}
	}, [ busy, error ] );

	function onKeyDown( e ) {
		if ( 'Escape' === e.key ) {
			e.stopPropagation();
			if ( ! busy ) {
				onCancel();
			}
			return;
		}
		if ( 'Tab' !== e.key ) {
			return;
		}
		const buttons = [
			...boxRef.current.querySelectorAll( 'button:not(:disabled)' ),
		];
		const active = boxRef.current.ownerDocument.activeElement;
		if ( ! buttons.length ) {
			e.preventDefault();
		} else if (
			e.shiftKey &&
			( active === buttons[ 0 ] || active === boxRef.current )
		) {
			e.preventDefault();
			buttons[ buttons.length - 1 ].focus();
		} else if ( ! e.shiftKey && active === buttons[ buttons.length - 1 ] ) {
			e.preventDefault();
			buttons[ 0 ].focus();
		}
	}

	function onBackdrop( e ) {
		if ( e.target === e.currentTarget && ! busy ) {
			onCancel();
		}
	}

	return createPortal(
		<div
			className="shaped-cart-admin shaped-cart-dialog"
			role="presentation"
			onMouseDown={ onBackdrop }
			onKeyDown={ onKeyDown }
		>
			<div
				ref={ boxRef }
				className="shaped-cart-dialog__box"
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="shaped-cart-dialog-title"
				aria-describedby="shaped-cart-dialog-text"
				tabIndex={ -1 }
			>
				<div className="shaped-cart-dialog__body">
					<h2 id="shaped-cart-dialog-title">{ title }</h2>
					<p id="shaped-cart-dialog-text">{ text }</p>
					{ error && (
						<p className="shaped-cart-dialog__error" role="alert">
							{ error }
						</p>
					) }
				</div>
				<div className="shaped-cart-dialog__foot">
					<button
						ref={ cancelRef }
						type="button"
						className="shaped-cart-dialog__cancel"
						disabled={ busy }
						onClick={ onCancel }
					>
						{ __( 'Cancel', 'reno-cart' ) }
					</button>
					<button
						type="button"
						className="shaped-cart-dialog__confirm"
						disabled={ busy }
						aria-busy={ busy }
						onClick={ onConfirm }
					>
						{ busy ? busyLabel : confirmLabel }
					</button>
				</div>
			</div>
		</div>,
		document.body
	);
}
