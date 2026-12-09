import { redirect } from '@sveltejs/kit';
import { clearSessionCookie, invalidateSession } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	throw redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ cookies, locals }) => {
		if (locals.sessionId) {
			invalidateSession(getDb(), locals.sessionId);
		}
		clearSessionCookie(cookies);
		throw redirect(303, '/login');
	}
};
