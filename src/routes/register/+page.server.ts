import { fail, redirect } from '@sveltejs/kit';
import { parseRegisterForm } from '#lib/server/auth/schemas';
import { createSession, registerUser, setSessionCookie } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ cookies, request, url }) => {
		const formData = await request.formData();
		const parsed = parseRegisterForm(formData);
		const rawUsername =
			typeof formData.get('username') === 'string' ? formData.get('username') : '';

		if (!parsed.ok) {
			return fail(400, { error: parsed.error, username: rawUsername });
		}

		const db = getDb();
		const created = registerUser(db, parsed.data.username, parsed.data.password);
		if (!created.ok) {
			return fail(400, { error: created.error, username: parsed.data.username });
		}

		const session = createSession(db, created.data.id);
		setSessionCookie(cookies, session.token, session.expiresAt, url.protocol === 'https:');
		throw redirect(303, '/');
	}
};
