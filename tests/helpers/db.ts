/**
 * Lightweight SQLite test-database and `FormData` helpers for integration tests.
 */
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import { seedNewUser } from '#lib/server/db/seed';

/**
 * Open a fresh migrated in-memory SQLite database for an integration test.
 */
export function openTestDb(): DbConnection {
	const conn = createDb(':memory:');
	runMigrations(conn.db);
	return conn;
}

/**
 * Insert a test user and return its tenant-scoped `UserDb` context, optionally running `seedNewUser`.
 */
export function createTestUserDb(
	conn: DbConnection,
	username = 'tester',
	options?: { seed?: boolean }
): UserDb {
	const user = conn.db
		.insert(users)
		.values({ username, passwordHash: 'scrypt:00:00' })
		.returning({ id: users.id })
		.get();
	if (options?.seed) {
		seedNewUser(conn.db, user.id);
	}
	return { db: conn.db, userId: user.id };
}

/**
 * Build a `FormData` instance from a plain string record for server form-action tests.
 */
export function makeFormData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}
