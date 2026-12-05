import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { uiState, users } from '#lib/server/db/schema';
import { getUiState, setUiState } from '#lib/server/ui-state';

/**
 * Create a test user and return its `UserDb` context.
 */
function createTestUserDb(conn: DbConnection, username = 'tester'): UserDb {
	const user = conn.db
		.insert(users)
		.values({ username, passwordHash: 'scrypt:00:00' })
		.returning({ id: users.id })
		.get();
	return { db: conn.db, userId: user.id };
}

describe('ui-state SQLite driver', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('returns a fresh default copy when a key is not stored yet', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		const first = getUiState(ctx, 'assets.hiddenColumns');
		expect(first).toEqual([]);

		first.push('brokerName');
		const second = getUiState(ctx, 'assets.hiddenColumns');
		expect(second).toEqual([]);
	});

	it('inserts and upserts validated UI state values', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		const inserted = setUiState(ctx, 'assets.hiddenColumns', ['marketValue', 'brokerName']);
		expect(inserted).toEqual({ ok: true, value: ['marketValue', 'brokerName'] });
		expect(getUiState(ctx, 'assets.hiddenColumns')).toEqual(['marketValue', 'brokerName']);

		const updated = setUiState(ctx, 'assets.hiddenColumns', ['maturityDate']);
		expect(updated).toEqual({ ok: true, value: ['maturityDate'] });
		expect(getUiState(ctx, 'assets.hiddenColumns')).toEqual(['maturityDate']);
	});

	it('isolates UI state entries per user', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const alice = createTestUserDb(conn, 'alice');
		const bob = createTestUserDb(conn, 'bob');

		setUiState(alice, 'assets.hiddenColumns', ['brokerName']);
		setUiState(bob, 'assets.hiddenColumns', ['marketValue']);

		expect(getUiState(alice, 'assets.hiddenColumns')).toEqual(['brokerName']);
		expect(getUiState(bob, 'assets.hiddenColumns')).toEqual(['marketValue']);
	});

	it('prunes stale column names and deduplicates entries on read', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		conn.db
			.insert(uiState)
			.values({
				userId: ctx.userId,
				key: 'assets.hiddenColumns',
				value: JSON.stringify(['brokerName', 'removedColumn', 'brokerName', 'marketValue'])
			})
			.run();

		expect(getUiState(ctx, 'assets.hiddenColumns')).toEqual(['brokerName', 'marketValue']);
	});

	it('falls back to default when stored JSON is malformed or has an invalid shape', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		conn.db
			.insert(uiState)
			.values({ userId: ctx.userId, key: 'assets.hiddenColumns', value: '{not-valid-json' })
			.run();
		expect(getUiState(ctx, 'assets.hiddenColumns')).toEqual([]);

		conn.db
			.insert(uiState)
			.values({
				userId: ctx.userId,
				key: 'assets.hiddenColumns',
				value: JSON.stringify({ wrong: 'shape' })
			})
			.onConflictDoUpdate({
				target: [uiState.userId, uiState.key],
				set: { value: JSON.stringify({ wrong: 'shape' }) }
			})
			.run();
		expect(getUiState(ctx, 'assets.hiddenColumns')).toEqual([]);
	});

	it('rejects invalid payloads when setting UI state', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(setUiState(ctx, 'assets.hiddenColumns', 'marketValue')).toEqual({
			ok: false,
			error: 'Valor inválido para estado de interface.'
		});
		expect(setUiState(ctx, 'assets.hiddenColumns', 123)).toEqual({
			ok: false,
			error: 'Valor inválido para estado de interface.'
		});
	});

	it('persists assets.sort and defaults to name ascending', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(getUiState(ctx, 'assets.sort')).toEqual({ key: 'name', dir: 'asc' });

		expect(setUiState(ctx, 'assets.sort', { key: 'xirr', dir: 'desc' })).toEqual({
			ok: true,
			value: { key: 'xirr', dir: 'desc' }
		});
		expect(getUiState(ctx, 'assets.sort')).toEqual({ key: 'xirr', dir: 'desc' });
	});

	it('falls back to default sort when stored sort is stale and rejects invalid sort payloads', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		conn.db
			.insert(uiState)
			.values({
				userId: ctx.userId,
				key: 'assets.sort',
				value: JSON.stringify({ key: 'removedColumn', dir: 'asc' })
			})
			.run();
		expect(getUiState(ctx, 'assets.sort')).toEqual({ key: 'name', dir: 'asc' });

		expect(setUiState(ctx, 'assets.sort', { key: 'unknown', dir: 'asc' }).ok).toBe(false);
		expect(setUiState(ctx, 'assets.sort', { key: 'xirr', dir: 'sideways' }).ok).toBe(false);
	});

	it('defaults dashboard.marketBenchmarks and normalizes/deduplicates symbols', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(getUiState(ctx, 'dashboard.marketBenchmarks')).toEqual([
			'^BVSP',
			'XFIX11.SA',
			'IVVB11.SA'
		]);

		const updated = setUiState(ctx, 'dashboard.marketBenchmarks', [
			' imab11.sa ',
			'IMAB11.SA',
			'^bvsp'
		]);
		expect(updated).toEqual({ ok: true, value: ['IMAB11.SA', '^BVSP'] });
		expect(getUiState(ctx, 'dashboard.marketBenchmarks')).toEqual(['IMAB11.SA', '^BVSP']);
		expect(setUiState(ctx, 'dashboard.marketBenchmarks', ['IMAB 11.SA']).ok).toBe(false);
	});

	it('defaults compare.benchmarks to CDI + IPCA and normalizes mixed BCB/market IDs', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(getUiState(ctx, 'compare.benchmarks')).toEqual(['CDI', 'IPCA']);

		const updated = setUiState(ctx, 'compare.benchmarks', [
			' cdi ',
			'imab11.sa',
			'CDI',
			'^bvsp',
			'selic'
		]);
		expect(updated).toEqual({ ok: true, value: ['CDI', 'IMAB11.SA', '^BVSP', 'SELIC'] });
		expect(getUiState(ctx, 'compare.benchmarks')).toEqual(['CDI', 'IMAB11.SA', '^BVSP', 'SELIC']);
		expect(setUiState(ctx, 'compare.benchmarks', ['BAD SYMBOL']).ok).toBe(false);
	});

	it('defaults nav.railExpanded to false, persists booleans, and rejects non-booleans', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		expect(getUiState(ctx, 'nav.railExpanded')).toBe(false);

		expect(setUiState(ctx, 'nav.railExpanded', true)).toEqual({ ok: true, value: true });
		expect(getUiState(ctx, 'nav.railExpanded')).toBe(true);

		expect(setUiState(ctx, 'nav.railExpanded', false)).toEqual({ ok: true, value: false });
		expect(getUiState(ctx, 'nav.railExpanded')).toBe(false);

		expect(setUiState(ctx, 'nav.railExpanded', 'true').ok).toBe(false);
		expect(setUiState(ctx, 'nav.railExpanded', 1).ok).toBe(false);
	});
});
