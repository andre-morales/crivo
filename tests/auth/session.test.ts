import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	authenticateUser,
	createSession,
	invalidateSession,
	registerUser,
	validateSessionToken
} from '#lib/server/auth/session';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { marketBenchmarks, sessions } from '#lib/server/db/schema';

describe('auth & session service', () => {
	let conn: DbConnection;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
	});

	afterEach(() => {
		vi.useRealTimers();
		conn.sqlite.close();
	});

	it('registers users with case-insensitive uniqueness and authenticates credentials', () => {
		const created = registerUser(conn.db, 'Andre.Silva', 'senha-secreta');
		expect(created.ok).toBe(true);
		if (!created.ok) return;
		expect(created.data.username).toBe('andre.silva');

		const seeded = conn.db
			.select()
			.from(marketBenchmarks)
			.where(eq(marketBenchmarks.userId, created.data.id))
			.all()
			.map((r) => r.symbol)
			.sort();
		expect(seeded).toEqual(['IVVB11.SA', 'XFIX11.SA', '^BVSP']);

		const duplicate = registerUser(conn.db, '  ANDRE.SILVA ', 'outra-senha');
		expect(duplicate).toEqual({
			ok: false,
			error: 'Este nome de usuário já está em uso.'
		});

		const okAuth = authenticateUser(conn.db, '  Andre.Silva ', 'senha-secreta');
		expect(okAuth).toEqual({
			ok: true,
			data: { id: created.data.id, username: 'andre.silva' }
		});

		expect(authenticateUser(conn.db, 'andre.silva', 'errada')).toEqual({
			ok: false,
			error: 'Usuário ou senha inválidos.'
		});
		expect(authenticateUser(conn.db, 'nao-existe', 'senha-secreta')).toEqual({
			ok: false,
			error: 'Usuário ou senha inválidos.'
		});
	});

	it('creates, validates, sliding-refreshes, expires, and invalidates sessions', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

		const reg = registerUser(conn.db, 'maria', 'senha123');
		expect(reg.ok).toBe(true);
		if (!reg.ok) return;

		const created = createSession(conn.db, reg.data.id);
		expect(validateSessionToken(conn.db, 'token-desconhecido')).toBeNull();

		// Day 5: valid and not yet eligible for sliding refresh (>= 15 days remaining)
		vi.setSystemTime(new Date('2026-01-06T00:00:00.000Z'));
		const early = validateSessionToken(conn.db, created.token);
		expect(early).not.toBeNull();
		expect(early!.user).toEqual({ id: reg.data.id, username: 'maria' });
		expect(early!.refreshed).toBe(false);

		// Day 20: < 15 days remaining -> extends expiresAt by 30 days
		vi.setSystemTime(new Date('2026-01-21T00:00:00.000Z'));
		const refreshed = validateSessionToken(conn.db, created.token);
		expect(refreshed).not.toBeNull();
		expect(refreshed!.refreshed).toBe(true);
		expect(refreshed!.expiresAt.toISOString()).toBe('2026-02-20T00:00:00.000Z');

		// Past refreshed expiration: deletes session row and returns null
		vi.setSystemTime(new Date('2026-02-21T00:00:00.000Z'));
		expect(validateSessionToken(conn.db, created.token)).toBeNull();
		expect(conn.db.select().from(sessions).all()).toHaveLength(0);

		// Explicit invalidation removes active session
		const second = createSession(conn.db, reg.data.id);
		expect(conn.db.select().from(sessions).all()).toHaveLength(1);
		invalidateSession(conn.db, second.sessionId);
		expect(conn.db.select().from(sessions).all()).toHaveLength(0);
		expect(validateSessionToken(conn.db, second.token)).toBeNull();
	});
});
