import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { indexRates } from '#lib/server/db/schema';
import { getIndexSyncStatus, syncAllBcbIndices, syncBcbIndex } from '#lib/server/bcb/sync';
import { toIsoDate } from '#lib/utils/date';

/**
 * Extract the URL string from a mocked fetch input parameter.
 */
function resolveRequestUrl(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

describe('BCB SGS sync integration', () => {
	let conn: DbConnection | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2025-01-10T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		conn?.sqlite.close();
		conn = null;
	});

	it('fetches BCB series, normalizes values, and upserts idempotently with delta sync', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const requestedUrls: string[] = [];
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = resolveRequestUrl(input);
			requestedUrls.push(url);
			if (url.includes('bcdata.sgs.12')) {
				return new Response(
					JSON.stringify([
						{ data: '02/01/2025', valor: '0.045513' },
						{ data: '03/01/2025', valor: '0.045513' }
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			if (url.includes('bcdata.sgs.433')) {
				return new Response(JSON.stringify([{ data: '01/01/2025', valor: '0.16' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return new Response(JSON.stringify([]), { status: 200 });
		});

		const results = await syncAllBcbIndices(conn.db, { fromDate: toIsoDate('2025-01-01') });

		expect(results.every((r) => r.ok)).toBe(true);
		expect(requestedUrls).toHaveLength(3);

		const cdiRows = conn.db.select().from(indexRates).where(eq(indexRates.indexName, 'CDI')).all();
		expect(cdiRows).toHaveLength(2);
		expect(cdiRows[0].date).toBe('2025-01-02');
		expect(cdiRows[0].value.toFixed()).toBe('0.00045513');

		const ipcaRows = conn.db
			.select()
			.from(indexRates)
			.where(eq(indexRates.indexName, 'IPCA'))
			.all();
		expect(ipcaRows).toHaveLength(1);
		expect(ipcaRows[0].value.toFixed()).toBe('0.0016');

		// Delta sync on CDI starts after 2025-01-03
		requestedUrls.length = 0;
		const deltaResult = await syncBcbIndex(conn.db, 'CDI');
		expect(deltaResult.ok).toBe(true);
		expect(deltaResult.fromDate).toBe('2025-01-04');
		expect(requestedUrls[0]).toContain('dataInicial=04/01/2025');

		const status = getIndexSyncStatus(conn.db);
		expect(status.find((s) => s.indexName === 'CDI')?.count).toBe(2);
		expect(status.find((s) => s.indexName === 'IPCA')?.latestDate).toBe('2025-01-01');
	});

	it('fails gracefully when offline without throwing or corrupting existing cache', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('fetch failed: EAI_AGAIN'));

		const result = await syncBcbIndex(conn.db, 'CDI', { fromDate: toIsoDate('2025-01-01') });

		expect(result.ok).toBe(false);
		expect(result.error).toContain('EAI_AGAIN');
		expect(getIndexSyncStatus(conn.db).find((s) => s.indexName === 'CDI')?.count).toBe(0);
	});
});
