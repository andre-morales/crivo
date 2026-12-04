import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { indexRates, users } from '#lib/server/db/schema';
import { getPortfolioDashboard } from '#lib/server/portfolio/dashboard';
import {
	createFixedIncomeAssetFromForm,
	createMarketValuationFromForm,
	createTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { seedNewUser } from '#lib/server/db/seed';
import { setUiState } from '#lib/server/ui-state';
import { toIsoDate } from '#lib/utils/date.ts';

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

describe('getPortfolioDashboard integration', () => {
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

	it('returns an empty dashboard cleanly when no assets exist', () => {
		const dashboard = getPortfolioDashboard(ctx, toIsoDate('2026-01-01'));
		expect(dashboard.totalAssetCount).toBe(0);
		expect(dashboard.openPositionCount).toBe(0);
		expect(dashboard.curve.grossValue.eq(0)).toBe(true);
		expect(dashboard.market).toBeNull();
		expect(dashboard.safety.protectedShare).toBeNull();
		expect(dashboard.openPositions).toEqual([]);
	});

	it('aggregates open and matured assets with partial mark-to-market, Bruto vs. Líquido, XIRR, and breakdowns', () => {
		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'IPCA',
					date: toIsoDate('2024-12-01'),
					value: d('0.005'),
					periodType: 'MONTHLY',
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

		// 1. Open CRA IPCA+ (EXEMPT) with coupon & amortization, no market valuation
		const cra = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CRA JBS 2030',
				rfType: 'CRA',
				indexer: 'IPCA_PLUS',
				ratePercent: '6,50',
				indexLagMonths: '1',
				maturityDate: '2030-05-15'
			})
		);
		expect(cra.ok).toBe(true);
		if (!cra.ok) return;

		createTransactionFromForm(
			ctx,
			cra.data.id,
			makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '20', grossAmount: '20000' })
		);
		createTransactionFromForm(
			ctx,
			cra.data.id,
			makeFormData({ type: 'AMORTIZATION', date: '2025-02-14', grossAmount: '2000' })
		);
		createTransactionFromForm(
			ctx,
			cra.data.id,
			makeFormData({ type: 'COUPON', date: '2025-02-14', grossAmount: '200' })
		);

		// 2. Open CDB PRE (REGRESSIVE_RF) with market valuation
		const cdb = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Pré 12%',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				indexer: 'PRE',
				ratePercent: '12,00',
				maturityDate: '2026-10-01'
			})
		);
		expect(cdb.ok).toBe(true);
		if (!cdb.ok) return;

		createTransactionFromForm(
			ctx,
			cdb.data.id,
			makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '10000' })
		);
		createMarketValuationFromForm(
			ctx,
			cdb.data.id,
			makeFormData({ date: '2025-06-01', unitPrice: '1100' })
		);

		// 3. Matured CDB PRE (should contribute to totals/XIRR, but NOT openPositions)
		const matured = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Vencido',
				rfType: 'CDB',
				taxRegime: 'EXEMPT',
				indexer: 'PRE',
				ratePercent: '10,00',
				maturityDate: '2025-04-01'
			})
		);
		expect(matured.ok).toBe(true);
		if (!matured.ok) return;

		createTransactionFromForm(
			ctx,
			matured.data.id,
			makeFormData({ type: 'BUY', date: '2024-04-01', quantity: '5', grossAmount: '5000' })
		);
		createTransactionFromForm(
			ctx,
			matured.data.id,
			makeFormData({ type: 'MATURITY', date: '2025-04-01', grossAmount: '5500' })
		);

		const dashboard = getPortfolioDashboard(ctx, toIsoDate('2025-06-01'));
		expect(dashboard.evaluationErrors).toEqual([]);
		expect(dashboard.totalAssetCount).toBe(3);
		expect(dashboard.openPositionCount).toBe(2);
		expect(dashboard.totalInvested.eq('35000')).toBe(true);
		expect(dashboard.remainingCostBasis.eq('28000')).toBe(true);
		expect(dashboard.totalSalesNet.eq('5500')).toBe(true);
		expect(dashboard.totalCashReceivedNet.eq('2200')).toBe(true);
		expect(dashboard.curve.xirrGross).not.toBeNull();
		expect(dashboard.curve.xirrNet).not.toBeNull();

		// Partial mark-to-market: 1 of 2 open positions marked
		expect(dashboard.market).not.toBeNull();
		expect(dashboard.market!.markedToMarketCount).toBe(1);
		expect(dashboard.market!.openPositionCount).toBe(2);
		expect(dashboard.market!.deltaVsCurveGross.isPositive()).toBe(true);

		// Open positions sorted descending by curve value (CRA ~18k > CDB ~10.4k; matured excluded)
		expect(dashboard.openPositions).toHaveLength(2);
		expect(dashboard.openPositions[0].name).toBe('CRA JBS 2030');
		expect(dashboard.openPositions[0].market.grossValue).toBeNull();
		expect(dashboard.openPositions[0].curve.grossValue.gt(18000)).toBe(true);
		expect(dashboard.openPositions[0].portfolioShare.gt(0.5)).toBe(true);
		expect(dashboard.openPositions[1].name).toBe('CDB Pré 12%');
		expect(dashboard.openPositions[1].market.grossValue?.eq('11000')).toBe(true);

		// Breakdowns & safety
		expect(dashboard.safety.protectedAssetCount).toBe(1);
		expect(dashboard.safety.unprotectedAssetCount).toBe(1);
		expect(dashboard.safety.protectedShare).not.toBeNull();
		expect(dashboard.byAssetClass).toHaveLength(1);
		expect(dashboard.byIndexer).toHaveLength(2);
		expect(dashboard.byMaturity).toHaveLength(2);

		// Performance series
		expect(dashboard.performance).not.toBeNull();
		expect(dashboard.performance!.dates.length).toBeGreaterThan(2);
		expect(dashboard.performance!.levels.curve.gross).toHaveLength(
			dashboard.performance!.dates.length
		);
		expect(dashboard.performance!.levels.curve.net).toHaveLength(
			dashboard.performance!.dates.length
		);
		expect(dashboard.performance!.benchmarks.map((b) => b.id)).toEqual([
			'CDI',
			'IPCA',
			'SELIC',
			'IVVB11.SA',
			'XFIX11.SA',
			'^BVSP'
		]);
		expect(
			dashboard.performance!.benchmarks.find((b) => b.id === toMarketBenchmarkId('^BVSP'))?.hasData
		).toBe(false);

		setUiState(ctx, 'dashboard.marketBenchmarks', ['^BVSP']);
		const narrowed = getPortfolioDashboard(ctx, toIsoDate('2025-06-01'));
		expect(narrowed.performance!.benchmarks.map((b) => b.id)).toEqual([
			'CDI',
			'IPCA',
			'SELIC',
			'^BVSP'
		]);
	});
});
