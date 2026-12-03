import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { cachedOnlineValuations, users } from '#lib/server/db/schema';
import { seedNewUser } from '#lib/server/db/seed';
import {
	getMarketSyncStatuses,
	syncAllMarketSymbols,
	syncSymbolQuotes
} from '#lib/server/quotes/sync';
import { toIsoDate } from '#lib/utils/date';

describe('Yahoo Finance benchmark sync integration', () => {
	let conn: DbConnection | null = null;
	let userId = 0;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2025-01-10T15:00:00Z'));
		conn = createDb(':memory:');
		runMigrations(conn.db);
		userId = conn.db
			.insert(users)
			.values({ username: 'tester', passwordHash: 'hash' })
			.returning({ id: users.id })
			.get().id;
		seedNewUser(conn.db, userId);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		conn?.sqlite.close();
		conn = null;
	});

	it('fetches IBOV (^BVSP), skips null bars, upserts idempotently, and supports delta sync', async () => {
		const jan01 = new Date(Date.UTC(2025, 0, 1, 13, 0, 0));
		const jan02 = new Date(Date.UTC(2025, 0, 2, 13, 0, 0));
		const jan03 = new Date(Date.UTC(2025, 0, 3, 13, 0, 0));

		const chartSpy = vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{ date: jan01, open: null, high: null, low: null, close: null, volume: null },
				{ date: jan02, open: 120000, high: 120500, low: 119800, close: 120123.45, volume: 100 },
				{ date: jan03, open: 120200, high: 121800, low: 120100, close: 121500.0, volume: 120 }
			]
		});

		const results = await syncAllMarketSymbols(
			{ db: conn!.db, userId },
			{ fromDate: toIsoDate('2025-01-01') }
		);
		expect(results).toHaveLength(3);
		expect(results.every((r) => r.ok)).toBe(true);
		expect(results.map((r) => r.symbol)).toEqual(['IVVB11.SA', 'XFIX11.SA', '^BVSP']);
		expect(results[2].insertedOrUpdated).toBe(2);
		expect(chartSpy).toHaveBeenCalledTimes(3);
		expect(chartSpy).toHaveBeenCalledWith(
			'^BVSP',
			expect.objectContaining({ period1: '2025-01-01', interval: '1d' })
		);
		expect(chartSpy).toHaveBeenCalledWith(
			'XFIX11.SA',
			expect.objectContaining({ period1: '2025-01-01', interval: '1d' })
		);
		expect(chartSpy).toHaveBeenCalledWith(
			'IVVB11.SA',
			expect.objectContaining({ period1: '2025-01-01', interval: '1d' })
		);

		const rows = conn!.db
			.select()
			.from(cachedOnlineValuations)
			.where(eq(cachedOnlineValuations.symbol, '^BVSP'))
			.all();
		expect(rows).toHaveLength(2);
		expect(rows[0].date).toBe('2025-01-02');
		expect(rows[0].closePrice.toFixed()).toBe('120123.45');
		expect(rows[1].date).toBe('2025-01-03');
		expect(rows[1].closePrice.toFixed()).toBe('121500');

		// Incremental delta sync uses 3-day overlap from 2025-01-03 -> 2024-12-31
		const deltaResult = await syncSymbolQuotes(conn!.db, '^BVSP', { isBenchmark: true });
		expect(deltaResult.ok).toBe(true);
		expect(deltaResult.fromDate).toBe('2024-12-31');

		const status = getMarketSyncStatuses({ db: conn!.db, userId });
		expect(status).toHaveLength(3);
		expect(status[0].symbol).toBe('IVVB11.SA');
		expect(status[0].count).toBe(2);
		expect(status[1].symbol).toBe('XFIX11.SA');
		expect(status[1].count).toBe(2);
		expect(status[2].symbol).toBe('^BVSP');
		expect(status[2].count).toBe(2);
		expect(status[2].earliestDate).toBe('2025-01-02');
		expect(status[2].latestDate).toBe('2025-01-03');
	});

	it('fails gracefully when offline without throwing or corrupting cache', async () => {
		vi.spyOn(YahooFinance.prototype, 'chart').mockRejectedValue(
			new Error('fetch failed: EAI_AGAIN')
		);

		const result = await syncSymbolQuotes(conn!.db, '^BVSP', {
			fromDate: toIsoDate('2025-01-01'),
			isBenchmark: true
		});
		expect(result.ok).toBe(false);
		expect(result.error).toContain('EAI_AGAIN');
		expect(getMarketSyncStatuses({ db: conn!.db, userId })[0].count).toBe(0);
	});
});
