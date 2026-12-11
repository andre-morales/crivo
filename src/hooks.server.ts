/**
 * SvelteKit server hook resolving session cookies and guarding authenticated routes.
 */
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import {
	clearSessionCookie,
	SESSION_COOKIE_NAME,
	setSessionCookie,
	validateSessionToken
} from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';

const PUBLIC_AUTH_ROUTES = new Set(['/login', '/register']);

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE_NAME);

	if (token) {
		const validated = validateSessionToken(getDb(), token);
		if (validated) {
			event.locals.user = validated.user;
			event.locals.sessionId = validated.sessionId;
			if (validated.refreshed) {
				setSessionCookie(
					event.cookies,
					token,
					validated.expiresAt,
					event.url.protocol === 'https:'
				);
			}
		} else {
			event.locals.user = null;
			event.locals.sessionId = null;
			clearSessionCookie(event.cookies);
		}
	} else {
		event.locals.user = null;
		event.locals.sessionId = null;
	}

	const { pathname } = event.url;
	const isPublicAuthRoute = PUBLIC_AUTH_ROUTES.has(pathname);

	if (!event.locals.user) {
		if (pathname.startsWith('/api/')) {
			return Response.json({ ok: false, error: 'Não autenticado.' }, { status: 401 });
		}
		if (event.isRemoteRequest) {
			return Response.json(
				{ type: 'error', error: { message: 'Não autenticado.' } },
				{ status: 401 }
			);
		}
		if (!isPublicAuthRoute) {
			throw redirect(303, '/login');
		}
	}

	if (event.locals.user && isPublicAuthRoute) {
		throw redirect(303, '/');
	}

	return resolve(event);
};
