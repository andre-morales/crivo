import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { uiState } from '#lib/server/db/schema';
import { getUiState, setUiState } from '#lib/server/ui-state';

describe('ui-state SQLite driver', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('returns a fresh default copy when a key is not stored yet', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const first = getUiState(conn.db, 'assets.hiddenColumns');
		expect(first).toEqual([]);

		first.push('brokerName');
		const second = getUiState(conn.db, 'assets.hiddenColumns');
		expect(second).toEqual([]);
	});

	it('inserts and upserts validated UI state values', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const inserted = setUiState(conn.db, 'assets.hiddenColumns', ['marketValue', 'brokerName']);
		expect(inserted).toEqual({ ok: true, value: ['marketValue', 'brokerName'] });
		expect(getUiState(conn.db, 'assets.hiddenColumns')).toEqual(['marketValue', 'brokerName']);

		const updated = setUiState(conn.db, 'assets.hiddenColumns', ['maturityDate']);
		expect(updated).toEqual({ ok: true, value: ['maturityDate'] });
		expect(getUiState(conn.db, 'assets.hiddenColumns')).toEqual(['maturityDate']);
	});

	it('prunes stale column names and deduplicates entries on read', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		conn.db
			.insert(uiState)
			.values({
				key: 'assets.hiddenColumns',
				value: JSON.stringify(['brokerName', 'removedColumn', 'brokerName', 'marketValue'])
			})
			.run();

		expect(getUiState(conn.db, 'assets.hiddenColumns')).toEqual(['brokerName', 'marketValue']);
	});

	it('falls back to default when stored JSON is malformed or has an invalid shape', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		conn.db.insert(uiState).values({ key: 'assets.hiddenColumns', value: '{not-valid-json' }).run();
		expect(getUiState(conn.db, 'assets.hiddenColumns')).toEqual([]);

		conn.db
			.insert(uiState)
			.values({ key: 'assets.hiddenColumns', value: JSON.stringify({ wrong: 'shape' }) })
			.onConflictDoUpdate({
				target: uiState.key,
				set: { value: JSON.stringify({ wrong: 'shape' }) }
			})
			.run();
		expect(getUiState(conn.db, 'assets.hiddenColumns')).toEqual([]);
	});

	it('rejects invalid payloads when setting UI state', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		expect(setUiState(conn.db, 'assets.hiddenColumns', 'marketValue')).toEqual({
			ok: false,
			error: 'Valor inválido para estado de interface.'
		});
		expect(setUiState(conn.db, 'assets.hiddenColumns', 123)).toEqual({
			ok: false,
			error: 'Valor inválido para estado de interface.'
		});
	});

	it('persists assets.sort and defaults to name ascending', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		expect(getUiState(conn.db, 'assets.sort')).toEqual({ key: 'name', dir: 'asc' });

		expect(setUiState(conn.db, 'assets.sort', { key: 'xirr', dir: 'desc' })).toEqual({
			ok: true,
			value: { key: 'xirr', dir: 'desc' }
		});
		expect(getUiState(conn.db, 'assets.sort')).toEqual({ key: 'xirr', dir: 'desc' });
	});

	it('falls back to default sort when stored sort is stale and rejects invalid sort payloads', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		conn.db
			.insert(uiState)
			.values({
				key: 'assets.sort',
				value: JSON.stringify({ key: 'removedColumn', dir: 'asc' })
			})
			.run();
		expect(getUiState(conn.db, 'assets.sort')).toEqual({ key: 'name', dir: 'asc' });

		expect(setUiState(conn.db, 'assets.sort', { key: 'unknown', dir: 'asc' }).ok).toBe(false);
		expect(setUiState(conn.db, 'assets.sort', { key: 'xirr', dir: 'sideways' }).ok).toBe(false);
	});
});
