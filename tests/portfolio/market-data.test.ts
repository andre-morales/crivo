import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import {
	cachedOnlineValuations,
	indexRates,
	projectionAssumptions,
	users
} from '#lib/server/db/schema';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
import { DEFAULT_PROJECTION_ASSUMPTIONS } from '#lib/server/portfolio/settings';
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
		expect(aliceBcb.getBenchmark('IBOV').earliestDate).toBeNull();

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
		expect(allFirst.getBenchmark('IBOV').get(toIsoDate('2025-01-02'))?.toFixed()).toBe('125000');
	});
});
