import { afterEach, describe, expect, it } from 'vitest';
import type { DbConnection } from '#lib/server/db';
import { getGeminiPreferences, saveGeminiPreferences } from '#lib/server/preferences';
import { createTestUserDb, openTestDb } from './helpers/db';

describe('preferences SQLite persistence', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('returns empty strings when preferences are not yet saved', () => {
		conn = openTestDb();
		const ctx = createTestUserDb(conn);

		expect(getGeminiPreferences(ctx)).toEqual({ apiKey: '', model: '' });
	});

	it('saves, updates, and clears hard Gemini preferences per user', () => {
		conn = openTestDb();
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
