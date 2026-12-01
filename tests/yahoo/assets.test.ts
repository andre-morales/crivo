import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { assets, marketValuations, users } from '#lib/server/db/schema';
import { syncYahooAssetPrices } from '#lib/server/yahoo/assets';
import { d } from '#lib/finance/decimal';
import { toIsoDate } from '#lib/utils/date';

describe('Yahoo asset price sync', () => {
	let conn: DbConnection | null = null;
	let userId = 0;
	let assetId = 0;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2025-01-10T15:00:00Z'));
		conn = createDb(':memory:');
		runMigrations(conn.db);
		userId = conn.db
			.insert(users)
			.values({ username: 'alice', passwordHash: 'hash' })
			.returning()
			.get().id;
		assetId = conn.db
			.insert(assets)
			.values({
				userId,
				name: 'FII Teste',
				ticker: 'TEST11.SA',
				assetClass: 'FII',
				taxRegime: 'REGRESSIVE_RF',
				yahooSyncEnabled: true
			})
			.returning()
			.get().id;
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		conn?.sqlite.close();
		conn = null;
	});

	it('stores Yahoo closes idempotently without overwriting same-date manual valuations', async () => {
		const chartSpy = vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{
					date: new Date(Date.UTC(2025, 0, 2, 13)),
					open: 10,
					high: 10,
					low: 10,
					close: 12.34,
					volume: 100
				}
			]
		});
		const ctx = { db: conn!.db, userId };
		conn!.db
			.insert(marketValuations)
			.values({
				assetId,
				date: toIsoDate('2025-01-02'),
				unitPrice: d('11'),
				source: 'MANUAL'
			})
			.run();

		const options = { fromDate: toIsoDate('2025-01-01') };
		const first = await syncYahooAssetPrices(ctx, assetId, options);
		const second = await syncYahooAssetPrices(ctx, assetId, options);
		expect(first.ok).toBe(true);
		expect(first.insertedOrUpdated).toBe(1);
		expect(second.ok).toBe(true);
		expect(second.insertedOrUpdated).toBe(1);
		expect(chartSpy).toHaveBeenCalledWith(
			'TEST11.SA',
			expect.objectContaining({ period1: '2025-01-01', interval: '1d' })
		);
		const rows = conn!.db
			.select()
			.from(marketValuations)
			.where(
				and(
					eq(marketValuations.assetId, assetId),
					eq(marketValuations.date, toIsoDate('2025-01-02'))
				)
			)
			.all();
		expect(rows).toHaveLength(2);
		expect(rows.find((row) => row.source === 'MANUAL')?.unitPrice.toFixed()).toBe('11');
		expect(rows.find((row) => row.source === 'YAHOO')?.unitPrice.toFixed()).toBe('12.34');
	});

	it('does not sync assets owned by another user or assets without opt-in', async () => {
		const spy = vi.spyOn(YahooFinance.prototype, 'chart');
		const disabledAsset = conn!.db
			.insert(assets)
			.values({
				userId,
				name: 'ETF desativado',
				ticker: 'TEST.SA',
				assetClass: 'ETF',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning()
			.get();
		const result = await syncYahooAssetPrices({ db: conn!.db, userId: userId + 1 }, assetId);
		const disabledResult = await syncYahooAssetPrices({ db: conn!.db, userId }, disabledAsset.id);
		expect(result.ok).toBe(false);
		expect(disabledResult.ok).toBe(false);
		expect(spy).not.toHaveBeenCalled();
	});
});
