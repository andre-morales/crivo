import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YahooFinance from 'yahoo-finance2';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { assets, cachedOnlineValuations, transactions, users } from '#lib/server/db/schema';
import { seedNewUser } from '#lib/server/db/seed';
import {
	createMarketBenchmark,
	deleteMarketBenchmark,
	listMarketBenchmarks
} from '#lib/server/quotes/benchmarks';
import {
	getMarketSyncStatuses,
	syncAllMarketSymbols,
	syncAssetOnlineQuotes
} from '#lib/server/quotes/sync';
import { toIsoDate } from '#lib/utils/date';

describe('market benchmarks sync & CRUD integration', () => {
	let conn: DbConnection;
	let alice: UserDb;
	let bob: UserDb;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2025-05-20T15:00:00Z'));

		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceId = conn.db
			.insert(users)
			.values({ username: 'alice', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get().id;
		const bobId = conn.db
			.insert(users)
			.values({ username: 'bob', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get().id;
		alice = { db: conn.db, userId: aliceId };
		bob = { db: conn.db, userId: bobId };
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		conn.sqlite.close();
	});

	it('seeds default market benchmarks idempotently per user', () => {
		seedNewUser(conn.db, alice.userId);
		seedNewUser(conn.db, alice.userId);

		expect(listMarketBenchmarks(alice)).toEqual(['IVVB11.SA', 'XFIX11.SA', '^BVSP']);
		expect(listMarketBenchmarks(bob)).toEqual([]);
	});

	it('auto-syncs on creation using tenant earliest transaction date - 7d and normalizes symbol', async () => {
		const aliceAssetId = conn.db
			.insert(assets)
			.values({
				userId: alice.userId,
				name: 'Alice Asset',
				assetClass: 'RENDA_FIXA',
				rfType: 'TESOURO',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.get().id;
		const bobAssetId = conn.db
			.insert(assets)
			.values({
				userId: bob.userId,
				name: 'Bob Asset',
				assetClass: 'RENDA_FIXA',
				rfType: 'TESOURO',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.get().id;

		// Bob has a much older transaction that must NOT leak into Alice's sync start date
		conn.db
			.insert(transactions)
			.values([
				{
					assetId: bobAssetId,
					type: 'BUY',
					date: toIsoDate('2020-01-10'),
					grossAmount: d('1000')
				},
				{
					assetId: aliceAssetId,
					type: 'BUY',
					date: toIsoDate('2025-05-10'),
					grossAmount: d('5000')
				}
			])
			.run();

		const chartSpy = vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{
					date: new Date('2025-05-05T13:00:00.000Z'),
					close: 100.1,
					adjclose: 100.25
				},
				{
					date: new Date('2025-05-06T13:00:00.000Z'),
					close: 101.0,
					adjclose: 101.2
				}
			]
		});

		const res = await createMarketBenchmark(alice, toMarketBenchmarkId(' imab11.sa '));
		expect(res.ok).toBe(true);
		if (!res.ok) return;

		expect(res.symbol).toBe('IMAB11.SA');
		expect(res.syncResult.fromDate).toBe('2025-05-03');
		expect(res.syncResult.insertedOrUpdated).toBe(2);
		expect(chartSpy).toHaveBeenCalledWith(
			'IMAB11.SA',
			expect.objectContaining({ period1: '2025-05-03', interval: '1d' })
		);

		expect(listMarketBenchmarks(alice)).toHaveLength(1);
		expect(listMarketBenchmarks(bob)).toHaveLength(0);
	});

	it('rejects duplicate symbols and failed provider syncs', async () => {
		const chartSpy = vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{
					date: new Date('2025-05-15T13:00:00.000Z'),
					close: 88.5,
					adjclose: 88.5
				}
			]
		});

		const first = await createMarketBenchmark(alice, toMarketBenchmarkId('B5P211.SA'));
		expect(first.ok).toBe(true);

		const dup = await createMarketBenchmark(alice, toMarketBenchmarkId('b5p211.sa'));
		expect(dup.ok).toBe(false);

		// Empty provider response with no cache rejects without inserting
		chartSpy.mockResolvedValueOnce({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: []
		});
		const emptyRes = await createMarketBenchmark(alice, toMarketBenchmarkId('INVALID.SA'));
		expect(emptyRes.ok).toBe(false);
		expect(listMarketBenchmarks(alice)).toHaveLength(1);
	});

	it('isolates benchmarks per tenant, deduplicates matching assets, and preserves cache on delete', async () => {
		seedNewUser(conn.db, alice.userId);

		vi.spyOn(YahooFinance.prototype, 'chart').mockResolvedValue({
			meta: { exchangeTimezoneName: 'America/Sao_Paulo' },
			quotes: [
				{
					date: new Date('2025-05-15T13:00:00.000Z'),
					close: 100,
					adjclose: 102
				}
			]
		});

		const imabId = toMarketBenchmarkId('IMAB11.SA');
		const aliceCreated = await createMarketBenchmark(alice, imabId);
		const bobCreated = await createMarketBenchmark(bob, imabId);
		expect(aliceCreated.ok).toBe(true);
		expect(bobCreated.ok).toBe(true);

		// Alice also holds IMAB11.SA as an online-enabled ETF
		const etfId = conn.db
			.insert(assets)
			.values({
				userId: alice.userId,
				name: 'ETF IMAB11',
				ticker: 'IMAB11.SA',
				assetClass: 'ETF',
				taxRegime: 'EQUITY',
				onlineSyncEnabled: true
			})
			.returning({ id: assets.id })
			.get().id;

		const statuses = getMarketSyncStatuses(alice);
		// 3 seeded + 1 added benchmark; ETF IMAB11.SA is deduplicated
		expect(statuses).toHaveLength(4);
		expect(statuses.map((s) => s.symbol)).toEqual(['IMAB11.SA', 'IVVB11.SA', 'XFIX11.SA', '^BVSP']);
		expect(statuses.every((s) => s.isBenchmark)).toBe(true);

		const syncAll = await syncAllMarketSymbols(alice);
		expect(syncAll).toHaveLength(4);
		expect(syncAll.find((r) => r.symbol === 'IMAB11.SA')?.isBenchmark).toBe(true);

		const assetSync = await syncAssetOnlineQuotes(alice, etfId);
		expect(assetSync.ok).toBe(true);
		expect(assetSync.isBenchmark).toBe(true);

		expect(deleteMarketBenchmark(bob, imabId)).toBe(true);
		expect(deleteMarketBenchmark(bob, imabId)).toBe(false);
		expect(listMarketBenchmarks(alice)).toHaveLength(4);

		expect(deleteMarketBenchmark(alice, toMarketBenchmarkId('imab11.sa'))).toBe(true);
		expect(listMarketBenchmarks(alice)).toHaveLength(3);
		expect(
			conn.db
				.select()
				.from(cachedOnlineValuations)
				.where(eq(cachedOnlineValuations.symbol, 'IMAB11.SA'))
				.all()
		).toHaveLength(1);
	});
});
