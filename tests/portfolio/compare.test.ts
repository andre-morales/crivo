import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { cachedOnlineValuations, indexRates, marketBenchmarks, users } from '#lib/server/db/schema';
import { seedNewUser } from '#lib/server/db/seed';
import { getPortfolioComparison } from '#lib/server/portfolio/compare';
import {
	createAssetFromForm,
	createFixedIncomeAssetFromForm,
	createTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { EMPTY_ASSET_FILTER } from '#lib/utils/asset-filter';
import { toIsoDate } from '#lib/utils/date';

/**
 * Helper to build FormData from a plain key/value object in integration tests.
 */
function makeFormData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('getPortfolioComparison integration', () => {
	let conn: DbConnection;
	let ctx: UserDb;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const user = conn.db
			.insert(users)
			.values({ username: 'tester', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get();
		ctx = { db: conn.db, userId: user.id };
		seedNewUser(conn.db, user.id);
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('returns empty counts and default benchmarks when portfolio has no assets', () => {
		const res = getPortfolioComparison(ctx, EMPTY_ASSET_FILTER, toIsoDate('2025-06-01'));
		expect(res.totalAssetCount).toBe(0);
		expect(res.matchedAssetCount).toBe(0);
		expect(res.comparison).toBeNull();
		expect(res.marketBenchmarks).toEqual(['IVVB11.SA', 'XFIX11.SA', '^BVSP']);
		expect(res.evaluationErrors).toEqual([]);
	});

	it('computes Shadow Portfolio with custom benchmarks and slices cleanly by AssetFilter', () => {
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
					value: d('0.005'),
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				}
			])
			.run();

		const customId = toMarketBenchmarkId('IMAB11.SA');
		conn.db.insert(marketBenchmarks).values({ userId: ctx.userId, symbol: customId }).run();
		conn.db
			.insert(cachedOnlineValuations)
			.values([
				{
					symbol: customId,
					date: toIsoDate('2025-01-02'),
					closePrice: d('100'),
					adjClosePrice: d('100'),
					source: 'YAHOO'
				},
				{
					symbol: customId,
					date: toIsoDate('2025-02-03'),
					closePrice: d('105'),
					adjClosePrice: d('105'),
					source: 'YAHOO'
				}
			])
			.run();

		const cra = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CRA Teste IPCA',
				rfType: 'CRA',
				indexer: 'IPCA_PLUS',
				ratePercent: '6,50',
				maturityDate: '2030-05-15'
			})
		);
		expect(cra.ok).toBe(true);
		if (!cra.ok) return;
		createTransactionFromForm(
			ctx,
			cra.data.id,
			makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '10000' })
		);

		const cdb = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Pré 12%',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				indexer: 'PRE',
				ratePercent: '12,00',
				maturityDate: '2027-01-01'
			})
		);
		expect(cdb.ok).toBe(true);
		if (!cdb.ok) return;
		createTransactionFromForm(
			ctx,
			cdb.data.id,
			makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '5', grossAmount: '5000' })
		);

		const fii = createAssetFromForm(
			ctx,
			makeFormData({ assetClass: 'FII', name: 'HGLG11', ticker: 'HGLG11.SA' })
		);
		expect(fii.ok).toBe(true);
		if (!fii.ok) return;
		createTransactionFromForm(
			ctx,
			fii.data.id,
			makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '100', grossAmount: '15000' })
		);

		const full = getPortfolioComparison(ctx, EMPTY_ASSET_FILTER, toIsoDate('2025-02-03'));
		expect(full.totalAssetCount).toBe(3);
		expect(full.matchedAssetCount).toBe(3);
		expect(full.facets.assetClasses).toEqual([
			{ value: 'RENDA_FIXA', count: 2 },
			{ value: 'FII', count: 1 }
		]);
		expect(full.comparison).not.toBeNull();
		const lastIdx = full.comparison!.dates.length - 1;
		expect(full.comparison!.cumulativeInvested.gross[lastIdx].eq('30000')).toBe(true);

		const imabBench = full.comparison!.benchmarks.find((b) => b.id === customId);
		expect(imabBench?.hasData).toBe(true);
		expect(imabBench?.shadow.gross.values[lastIdx].toFixed(2)).toBe('31500.00');
		expect(imabBench?.shadow.gross.profit?.toFixed(2)).toBe('1500.00');

		// Filter slice: CRA + IPCA_PLUS only (1 asset of 3), while facets remain portfolio-wide
		const sliced = getPortfolioComparison(
			ctx,
			{ assetClasses: ['RENDA_FIXA'], rfTypes: ['CRA'], indexers: ['IPCA_PLUS'], query: '' },
			toIsoDate('2025-02-03')
		);
		expect(sliced.totalAssetCount).toBe(3);
		expect(sliced.matchedAssetCount).toBe(1);
		expect(sliced.facets.assetClasses).toHaveLength(2);
		const slicedLast = sliced.comparison!.dates.length - 1;
		expect(sliced.comparison!.cumulativeInvested.gross[slicedLast].eq('10000')).toBe(true);
		const slicedImab = sliced.comparison!.benchmarks.find((b) => b.id === customId);
		expect(slicedImab?.shadow.gross.values[slicedLast].toFixed(2)).toBe('10500.00');

		// Empty intersection
		const emptySlice = getPortfolioComparison(
			ctx,
			{ assetClasses: ['RENDA_FIXA'], rfTypes: ['CRA'], indexers: ['PRE'], query: '' },
			toIsoDate('2025-02-03')
		);
		expect(emptySlice.totalAssetCount).toBe(3);
		expect(emptySlice.matchedAssetCount).toBe(0);
		expect(emptySlice.comparison).toBeNull();

		// Fewer than 2 days of history for matching slice
		const sameDay = getPortfolioComparison(ctx, EMPTY_ASSET_FILTER, toIsoDate('2025-01-02'));
		expect(sameDay.matchedAssetCount).toBe(3);
		expect(sameDay.comparison).toBeNull();
	});
});
