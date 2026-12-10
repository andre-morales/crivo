import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import { getGeminiPreferences, saveGeminiPreferences } from '#lib/server/preferences';

function createTestUserDb(conn: DbConnection, username = 'tester'): UserDb {
	const user = conn.db
		.insert(users)
		.values({ username, passwordHash: 'scrypt:00:00' })
		.returning({ id: users.id })
		.get();
	return { db: conn.db, userId: user.id };
}

describe('preferences SQLite persistence', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('returns empty strings when preferences are not yet saved', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(getGeminiPreferences(ctx)).toEqual({ apiKey: '', model: '' });
	});

	it('saves, updates, and clears hard Gemini preferences per user', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const userA = createTestUserDb(conn, 'alice');
		const userB = createTestUserDb(conn, 'bob');

		saveGeminiPreferences(userA, {
			apiKey: '  AIza-test-key  ',
			model: 'gemini-2.5-flash'
		});
		expect(getGeminiPreferences(userA)).toEqual({
			apiKey: 'AIza-test-key',
			model: 'gemini-2.5-flash'
		});
		expect(getGeminiPreferences(userB)).toEqual({ apiKey: '', model: '' });

		saveGeminiPreferences(userA, {
			apiKey: '',
			model: 'gemini-2.5-pro'
		});
		expect(getGeminiPreferences(userA)).toEqual({
			apiKey: '',
			model: 'gemini-2.5-pro'
		});
	});
});
