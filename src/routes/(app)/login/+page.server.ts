import { fail, redirect } from '@sveltejs/kit';
import { parseLoginForm } from '#lib/server/auth/schemas';
import { authenticateUser, createSession, setSessionCookie } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ cookies, request, url }) => {
		const formData = await request.formData();
		const parsed = parseLoginForm(formData);
		const rawUsername =
			typeof formData.get('username') === 'string' ? formData.get('username') : '';

		if (!parsed.ok) {
			return fail(400, { error: parsed.error, username: rawUsername });
		}

		const db = getDb();
		const auth = authenticateUser(db, parsed.data.username, parsed.data.password);
		if (!auth.ok) {
			return fail(400, { error: auth.error, username: parsed.data.username });
		}

		const session = createSession(db, auth.data.id);
		setSessionCookie(cookies, session.token, session.expiresAt, url.protocol === 'https:');
		throw redirect(303, '/');
	}
};
