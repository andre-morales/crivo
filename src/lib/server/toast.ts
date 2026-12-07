/**
 * Server-side flash cookie and form-action toast helpers for SvelteKit routes.
 */
import { getRequestEvent } from '$app/server';
import { parseToastPayload, type ToastPayload, type ToastVariant } from '#lib/utils/toast';

export const FLASH_TOAST_COOKIE_NAME = 'crivo_flash';

const FLASH_TOAST_MAX_AGE_SECONDS = 60;

/**
 * Wrap a toast payload under the `{ toast }` key for SvelteKit form action responses.
 * Can be returned directly or spread alongside non-toast action fields.
 */
export function toast(variant: ToastVariant, message: string): { toast: ToastPayload } {
	return { toast: { variant, message } };
}

/**
 * Persist a one-time flash toast cookie for consumption after a `redirect(303)` response.
 */
export function setFlashToast(variant: ToastVariant, message: string): void {
	const { cookies, url } = getRequestEvent();
	const payload: ToastPayload = { variant, message };
	cookies.set(FLASH_TOAST_COOKIE_NAME, JSON.stringify(payload), {
		httpOnly: true,
		sameSite: 'lax',
		path: '/',
		secure: url.protocol === 'https:',
		maxAge: FLASH_TOAST_MAX_AGE_SECONDS
	});
}

/**
 * Read, validate, and immediately clear the one-time flash toast cookie if present.
 */
export function consumeFlashToast(): ToastPayload | null {
	const { cookies } = getRequestEvent();
	const raw = cookies.get(FLASH_TOAST_COOKIE_NAME);
	if (raw === undefined) {
		return null;
	}

	cookies.delete(FLASH_TOAST_COOKIE_NAME, { path: '/' });

	try {
		const parsed: unknown = JSON.parse(raw);
		return parseToastPayload(parsed);
	} catch {
		return null;
	}
}
