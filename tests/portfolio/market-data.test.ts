import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeBenchmarkSeries, toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import {
	cachedOnlineValuations,
	indexRates,
	marketBenchmarks,
	projectionAssumptions,
	users
} from '#lib/server/db/schema';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
import { DEFAULT_PROJECTION_ASSUMPTIONS } from '#lib/server/portfolio/settings';
import { seedNewUser } from '#lib/server/db/seed';
import { toIsoDate } from '#lib/utils/date';

describe('MarketDataProvider integration', () => {
	let conn: DbConnection;
	let alice: UserDb;
	let bob: UserDb;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceRow = conn.db
			.insert(users)
			.values({ username: 'alice', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get();
		const bobRow = conn.db
			.insert(users)
			.values({ username: 'bob', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get();
		alice = { db: conn.db, userId: aliceRow.id };
		bob = { db: conn.db, userId: bobRow.id };
		seedNewUser(conn.db, alice.userId);

		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'CDI',
					date: toIsoDate('2025-01-02'),
					value: d('0.0005'),
					periodType: 'DAILY',
					source: 'BCB_SGS'
				},
				{
					indexName: 'IPCA',
					date: toIsoDate('2025-01-01'),
					value: d('0.004'),
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				}
			])
			.run();

		conn.db
			.insert(cachedOnlineValuations)
			.values({
				symbol: '^BVSP',
				date: toIsoDate('2025-01-02'),
				closePrice: d('125000'),
				adjClosePrice: d('125000'),
				source: 'YAHOO'
			})
			.run();

		conn.db
			.insert(projectionAssumptions)
			.values({
				userId: alice.userId,
				indexName: 'CDI',
				annualRate: d('0.1325')
			})
			.run();
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('getBcbRates loads BCB rates and tenant assumptions without external benchmark prices', () => {
		const aliceProvider = new MarketDataProvider(alice);
		const bobProvider = new MarketDataProvider(bob);

		const aliceBcb = aliceProvider.getBcbRates();
		const bobBcb = bobProvider.getBcbRates();

		expect(aliceBcb.getDailyIndex('CDI').get(toIsoDate('2025-01-02'))?.toFixed()).toBe('0.0005');
		expect(aliceBcb.getMonthlyIndex('IPCA').get(toIsoDate('2025-01-01'))?.toFixed()).toBe('0.004');
		expect(aliceBcb.getBenchmark(toMarketBenchmarkId('^BVSP')).earliestDate).toBeNull();

		expect(aliceBcb.getAssumption('CDI')?.toFixed()).toBe('0.1325');
		expect(aliceBcb.getAssumption('IPCA')?.toFixed()).toBe(
			DEFAULT_PROJECTION_ASSUMPTIONS.IPCA.toFixed()
		);
		expect(bobBcb.getAssumption('CDI')?.toFixed()).toBe(
			DEFAULT_PROJECTION_ASSUMPTIONS.CDI.toFixed()
		);
	});

	it('memoizes getBcbRates and getAllRates per provider and reuses BCB series', () => {
		const provider = new MarketDataProvider(alice);

		const bcbFirst = provider.getBcbRates();
		const bcbSecond = provider.getBcbRates();
		expect(bcbSecond).toBe(bcbFirst);

		const allFirst = provider.getAllRates();
		const allSecond = provider.getAllRates();
		expect(allSecond).toBe(allFirst);

		expect(allFirst.getDailyIndex('CDI')).toBe(bcbFirst.getDailyIndex('CDI'));
		expect(allFirst.getMonthlyIndex('IPCA')).toBe(bcbFirst.getMonthlyIndex('IPCA'));
		expect(
			allFirst.getBenchmark(toMarketBenchmarkId('^BVSP')).get(toIsoDate('2025-01-02'))?.toFixed()
		).toBe('125000');
	});

	it('loads tenant-scoped market benchmarks using adjClosePrice and supports symbol filtering', () => {
		const imabId = toMarketBenchmarkId('IMAB11.SA');
		conn.db.insert(marketBenchmarks).values({ userId: alice.userId, symbol: imabId }).run();

		conn.db
			.insert(cachedOnlineValuations)
			.values([
				{
					symbol: 'IMAB11.SA',
					date: toIsoDate('2025-01-02'),
					closePrice: d('95'),
					adjClosePrice: d('100'),
					source: 'YAHOO'
				},
				{
					symbol: 'IMAB11.SA',
					date: toIsoDate('2025-01-03'),
					closePrice: d('96'),
					adjClosePrice: d('105'),
					source: 'YAHOO'
				}
			])
			.run();

		const aliceProvider = new MarketDataProvider(alice);
		const bobProvider = new MarketDataProvider(bob);

		const allAliceDefs = aliceProvider.getMarketBenchmarkDefinitions();
		expect(allAliceDefs.map((dDef) => dDef.id)).toEqual([
			imabId,
			toMarketBenchmarkId('IVVB11.SA'),
			toMarketBenchmarkId('XFIX11.SA'),
			toMarketBenchmarkId('^BVSP')
		]);
		expect(aliceProvider.getMarketBenchmarkDefinitions()).toBe(allAliceDefs);
		expect(bobProvider.getMarketBenchmarkDefinitions()).toEqual([]);

		const filteredDefs = aliceProvider.getMarketBenchmarkDefinitions(new Set([imabId]));
		expect(filteredDefs).toEqual([
			{
				id: imabId,
				label: 'IMAB11.SA',
				source: 'EXTERNAL_PRICE',
				defaultVisible: false
			}
		]);

		expect(
			aliceProvider.getAllRates().getBenchmark(imabId).get(toIsoDate('2025-01-02'))?.toFixed()
		).toBe('100');
		expect(bobProvider.getAllRates().getBenchmark(imabId).earliestDate).toBeNull();

		const series = computeBenchmarkSeries({
			dates: [toIsoDate('2025-01-02'), toIsoDate('2025-01-03')],
			marketData: aliceProvider.getAllRates(),
			marketBenchmarks: filteredDefs
		});
		const imabSeries = series.find((s) => s.id === imabId);
		expect(imabSeries?.hasData).toBe(true);
		expect(imabSeries?.levels[1].toFixed(2)).toBe('1.05');
	});
});
