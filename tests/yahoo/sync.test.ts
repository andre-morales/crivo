import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { benchmarkPrices } from '#lib/server/db/schema';
import {
	getMarketBenchmarkSyncStatus,
	syncAllMarketBenchmarks,
	syncMarketBenchmark
} from '#lib/server/quotes/benchmarks';
import { toIsoDate } from '#lib/utils/date';

describe('Yahoo Finance benchmark sync integration', () => {
	let conn: DbConnection | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2025-01-10T15:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		conn?.sqlite.close();
		conn = null;
	});

	it('fetches IBOV (^BVSP), skips null bars, upserts idempotently, and supports delta sync', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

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

		const results = await syncAllMarketBenchmarks(conn.db, { fromDate: toIsoDate('2025-01-01') });
		expect(results).toHaveLength(3);
		expect(results.every((r) => r.ok)).toBe(true);
		expect(results.map((r) => r.benchmarkId)).toEqual(['IBOV', 'IFIX', 'IVVB11']);
		expect(results[0].insertedOrUpdated).toBe(2);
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

		const rows = conn.db
			.select()
			.from(benchmarkPrices)
			.where(eq(benchmarkPrices.benchmarkId, 'IBOV'))
			.all();
		expect(rows).toHaveLength(2);
		expect(rows[0].date).toBe('2025-01-02');
		expect(rows[0].closePrice.toFixed()).toBe('120123.45');
		expect(rows[1].date).toBe('2025-01-03');
		expect(rows[1].closePrice.toFixed()).toBe('121500');

		// Incremental delta sync uses 3-day overlap from 2025-01-03 -> 2024-12-31
		const deltaResult = await syncMarketBenchmark(conn.db, 'IBOV');
		expect(deltaResult.ok).toBe(true);
		expect(deltaResult.fromDate).toBe('2024-12-31');

		const status = getMarketBenchmarkSyncStatus(conn.db);
		expect(status).toHaveLength(3);
		expect(status[0].count).toBe(2);
		expect(status[0].earliestDate).toBe('2025-01-02');
		expect(status[0].latestDate).toBe('2025-01-03');
		expect(status[1].benchmarkId).toBe('IFIX');
		expect(status[1].count).toBe(2);
		expect(status[2].benchmarkId).toBe('IVVB11');
		expect(status[2].count).toBe(2);
	});

	it('fails gracefully when offline without throwing or corrupting cache', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		vi.spyOn(YahooFinance.prototype, 'chart').mockRejectedValue(
			new Error('fetch failed: EAI_AGAIN')
		);

		const result = await syncMarketBenchmark(conn.db, 'IBOV', {
			fromDate: toIsoDate('2025-01-01')
		});
		expect(result.ok).toBe(false);
		expect(result.error).toContain('EAI_AGAIN');
		expect(getMarketBenchmarkSyncStatus(conn.db)[0].count).toBe(0);
	});
});
