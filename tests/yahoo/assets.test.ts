import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import {
	assets,
	cachedOnlineValuations,
	manualValuations,
	transactions,
	users
} from '#lib/server/db/schema';
import { syncAssetOnlineQuotes } from '#lib/server/quotes/sync';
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
				onlineSyncEnabled: true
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
			.insert(manualValuations)
			.values({
				assetId,
				date: toIsoDate('2025-01-02'),
				unitPrice: d('11')
			})
			.run();

		const options = { fromDate: toIsoDate('2025-01-01') };
		const first = await syncAssetOnlineQuotes(ctx, assetId, options);
		const second = await syncAssetOnlineQuotes(ctx, assetId, options);
		expect(first.ok).toBe(true);
		expect(first.insertedOrUpdated).toBe(1);
		expect(second.ok).toBe(true);
		expect(second.insertedOrUpdated).toBe(1);
		expect(chartSpy).toHaveBeenCalledWith(
			'TEST11.SA',
			expect.objectContaining({ period1: '2025-01-01', interval: '1d' })
		);
		const manualRows = conn!.db
			.select()
			.from(manualValuations)
			.where(
				and(
					eq(manualValuations.assetId, assetId),
					eq(manualValuations.date, toIsoDate('2025-01-02'))
				)
			)
			.all();
		const onlineRows = conn!.db
			.select()
			.from(cachedOnlineValuations)
			.where(
				and(
					eq(cachedOnlineValuations.symbol, 'TEST11.SA'),
					eq(cachedOnlineValuations.date, toIsoDate('2025-01-02'))
				)
			)
			.all();
		expect(manualRows).toHaveLength(1);
		expect(manualRows[0].unitPrice.toFixed()).toBe('11');
		expect(onlineRows).toHaveLength(1);
		expect(onlineRows[0].closePrice.toFixed()).toBe('12.34');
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
		const result = await syncAssetOnlineQuotes({ db: conn!.db, userId: userId + 1 }, assetId);
		const disabledResult = await syncAssetOnlineQuotes({ db: conn!.db, userId }, disabledAsset.id);
		expect(result.ok).toBe(false);
		expect(disabledResult.ok).toBe(false);
		expect(spy).not.toHaveBeenCalled();
	});

	it('starts 7 days before earliest transaction and backfills when an older transaction is added', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const bobId = conn.db
			.insert(users)
			.values({ username: 'bob', passwordHash: 'hash' })
			.returning({ id: users.id })
			.get().id;
		const etfId = conn.db
			.insert(assets)
			.values({
				userId: bobId,
				name: 'Test ETF',
				ticker: 'BOVA11.SA',
				assetClass: 'ETF',
				taxRegime: 'EQUITY',
				onlineSyncEnabled: true
			})
			.returning({ id: assets.id })
			.get().id;

		conn.db
			.insert(transactions)
			.values({
				assetId: etfId,
				type: 'BUY',
				date: toIsoDate('2025-05-11'),
				quantity: d('10'),
				unitPrice: d('120'),
				grossAmount: d('1200')
			})
			.run();

		vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{
					date: new Date('2025-05-08T13:00:00.000Z'),
					close: 120,
					adjclose: 120
				}
			]
		});

		const ctx = { db: conn.db, userId: bobId };
		const first = await syncAssetOnlineQuotes(ctx, etfId);
		expect(first.ok).toBe(true);
		expect(first.fromDate).toBe('2025-05-04');

		// Add an older transaction and verify automatic backfill
		conn.db
			.insert(transactions)
			.values({
				assetId: etfId,
				type: 'BUY',
				date: toIsoDate('2025-03-10'),
				quantity: d('5'),
				unitPrice: d('110'),
				grossAmount: d('550')
			})
			.run();

		const second = await syncAssetOnlineQuotes(ctx, etfId);
		expect(second.ok).toBe(true);
		expect(second.fromDate).toBe('2025-03-03');
	});
});
