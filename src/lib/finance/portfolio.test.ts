import { describe, expect, it } from 'vitest';
import { type IsoDate, toIsoDate } from '#lib/utils/date';
import { d, ZERO } from './decimal';
import { aggregatePortfolio, type PortfolioAssetSnapshot } from './portfolio';

describe('aggregatePortfolio', () => {
	it('returns zeroed metrics and empty breakdowns for an empty portfolio', () => {
		const summary = aggregatePortfolio([], toIsoDate('2026-01-01'));

		expect(summary.totalAssetCount).toBe(0);
		expect(summary.openPositionCount).toBe(0);
		expect(summary.curve.grossValue.isZero()).toBe(true);
		expect(summary.curve.xirrGross).toBeNull();
		expect(summary.market).toBeNull();
		expect(summary.safety.protectedShare).toBeNull();
		expect(summary.safety.protectedAssetCount).toBe(0);
		expect(summary.safety.unprotectedAssetCount).toBe(0);
		expect(summary.byAssetClass).toEqual([]);
		expect(summary.byIndexer).toEqual([]);
		expect(summary.byMaturity).toEqual([]);
	});

	it('consolidates multi-asset Curva vs Mercado with partial mark-to-market fallback', () => {
		const positions: PortfolioAssetSnapshot[] = [
			{
				assetId: 1,
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				indexer: 'PRE',
				maturityDate: toIsoDate('2026-06-01'), // UP_TO_1Y from 2026-01-01
				isOpen: true,
				isEstimated: false,
				totalInvested: d('10000'),
				remainingCostBasis: d('10000'),
				totalCouponsNet: ZERO,
				totalAmortizationsNet: ZERO,
				totalSalesNet: ZERO,
				totalCashReceivedNet: ZERO,
				curve: {
					grossValue: d('11200'),
					estimatedIr: d('210'), // 17.5% on 1200
					netValue: d('10990')
				},
				market: {
					grossValue: d('11500'),
					estimatedIr: d('262.50'),
					netValue: d('11237.50')
				},
				transactions: [
					{
						id: 1,
						type: 'BUY',
						date: toIsoDate('2025-01-01'),
						quantity: d('10'),
						grossAmount: d('10000')
					}
				]
			},
			{
				assetId: 2,
				assetClass: 'RENDA_FIXA',
				rfType: 'CRA',
				indexer: 'IPCA_PLUS',
				maturityDate: toIsoDate('2030-01-01'), // 3Y_TO_5Y (1461 days)
				isOpen: true,
				isEstimated: true,
				totalInvested: d('20000'),
				remainingCostBasis: d('15000'),
				totalCouponsNet: d('500'),
				totalAmortizationsNet: d('5000'),
				totalSalesNet: ZERO,
				totalCashReceivedNet: d('5500'),
				curve: {
					grossValue: d('16500'),
					estimatedIr: ZERO,
					netValue: d('16500')
				},
				market: null, // unmarked -> should fall back to curve in consolidated market
				transactions: [
					{
						id: 2,
						type: 'BUY',
						date: toIsoDate('2025-01-01'),
						quantity: d('20'),
						grossAmount: d('20000')
					},
					{ id: 3, type: 'AMORTIZATION', date: toIsoDate('2025-07-01'), grossAmount: d('5000') },
					{ id: 4, type: 'COUPON', date: toIsoDate('2025-07-01'), grossAmount: d('500') }
				]
			}
		];

		const summary = aggregatePortfolio(positions, toIsoDate('2026-01-01'));

		expect(summary.totalAssetCount).toBe(2);
		expect(summary.openPositionCount).toBe(2);
		expect(summary.estimatedPositionCount).toBe(1);
		expect(summary.totalInvested.toFixed(2)).toBe('30000.00');
		expect(summary.remainingCostBasis.toFixed(2)).toBe('25000.00');
		expect(summary.totalCashReceivedNet.toFixed(2)).toBe('5500.00');
		expect(summary.curve.grossValue.toFixed(2)).toBe('27700.00');
		expect(summary.curve.netValue.toFixed(2)).toBe('27490.00');
		// Total return = 27700 + 5500 - 30000 = 3200
		expect(summary.curve.totalReturnGross.toFixed(2)).toBe('3200.00');
		expect(summary.curve.xirrGross).not.toBeNull();
		expect(summary.curve.xirrNet!.lt(summary.curve.xirrGross!)).toBe(true);

		// Consolidated market = 11500 + 16500 (fallback) = 28000 -> delta = +300
		expect(summary.market).not.toBeNull();
		expect(summary.market!.markedToMarketCount).toBe(1);
		expect(summary.market!.openPositionCount).toBe(2);
		expect(summary.market!.grossValue.toFixed(2)).toBe('28000.00');
		expect(summary.market!.deltaVsCurveGross.toFixed(2)).toBe('300.00');

		// Safety: CDB (11,200) protected vs CRA (16,500) unprotected -> 11200 / 27700
		expect(summary.safety.protectedAssetCount).toBe(1);
		expect(summary.safety.unprotectedAssetCount).toBe(1);
		expect(summary.safety.protectedGrossValue.toFixed(2)).toBe('11200.00');
		expect(summary.safety.unprotectedGrossValue.toFixed(2)).toBe('16500.00');
		expect(summary.safety.protectedShare?.toFixed(4)).toBe(d('11200').div('27700').toFixed(4));

		// Breakdowns
		expect(summary.byAssetClass).toHaveLength(1);
		expect(summary.byAssetClass[0].share.toFixed(4)).toBe('1.0000');
		expect(summary.byIndexer).toHaveLength(2);
		expect(summary.byIndexer[0].key).toBe('IPCA_PLUS'); // 16500 > 11200
		expect(summary.byMaturity.map((b) => b.key)).toEqual(['UP_TO_1Y', '3Y_TO_5Y']);
	});

	it('includes closed/matured assets in totals and XIRR but excludes them from open allocations', () => {
		const positions: PortfolioAssetSnapshot[] = [
			{
				assetId: 1,
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				indexer: 'PRE',
				maturityDate: toIsoDate('2025-12-01'),
				isOpen: false,
				isEstimated: false,
				totalInvested: d('10000'),
				remainingCostBasis: ZERO,
				totalCouponsNet: ZERO,
				totalAmortizationsNet: ZERO,
				totalSalesNet: d('11200'),
				totalCashReceivedNet: ZERO,
				curve: {
					grossValue: ZERO,
					estimatedIr: ZERO,
					netValue: ZERO
				},
				market: null,
				transactions: [
					{
						id: 1,
						type: 'BUY',
						date: toIsoDate('2024-12-01'),
						quantity: d('10'),
						grossAmount: d('10000')
					},
					{ id: 2, type: 'MATURITY', date: toIsoDate('2025-12-01'), grossAmount: d('11200') }
				]
			}
		];

		const summary = aggregatePortfolio(positions, toIsoDate('2026-01-01'));
		expect(summary.totalAssetCount).toBe(1);
		expect(summary.openPositionCount).toBe(0);
		expect(summary.totalInvested.toFixed(2)).toBe('10000.00');
		expect(summary.totalSalesNet.toFixed(2)).toBe('11200.00');
		expect(summary.curve.totalReturnGross.toFixed(2)).toBe('1200.00');
		expect(summary.curve.xirrGross?.toFixed(4)).toBe('0.1200');
		expect(summary.byAssetClass).toEqual([]);
		expect(summary.byIndexer).toEqual([]);
		expect(summary.byMaturity).toEqual([]);
	});

	it('classifies all 6 maturity horizons in chronological order', () => {
		const mk = (id: number, maturityDate: IsoDate | null): PortfolioAssetSnapshot => ({
			assetId: id,
			assetClass: 'RENDA_FIXA',
			rfType: 'LCI',
			indexer: 'CDI_PCT',
			maturityDate,
			isOpen: true,
			isEstimated: false,
			totalInvested: d('1000'),
			remainingCostBasis: d('1000'),
			totalCouponsNet: ZERO,
			totalAmortizationsNet: ZERO,
			totalSalesNet: ZERO,
			totalCashReceivedNet: ZERO,
			curve: {
				grossValue: d('1000'),
				estimatedIr: ZERO,
				netValue: d('1000')
			},
			market: null,
			transactions: [
				{ id, type: 'BUY', date: toIsoDate('2025-01-01'), quantity: d('1'), grossAmount: d('1000') }
			]
		});

		const summary = aggregatePortfolio(
			[
				mk(1, null),
				mk(2, toIsoDate('2035-01-01')),
				mk(3, toIsoDate('2029-06-01')),
				mk(4, toIsoDate('2027-06-01')),
				mk(5, toIsoDate('2026-06-01')),
				mk(6, toIsoDate('2025-12-15'))
			],
			toIsoDate('2026-01-01')
		);

		expect(summary.byMaturity.map((b) => b.key)).toEqual([
			'OVERDUE',
			'UP_TO_1Y',
			'1Y_TO_3Y',
			'3Y_TO_5Y',
			'OVER_5Y',
			'NO_MATURITY'
		]);
		const totalShare = summary.byMaturity.reduce((acc, b) => acc.plus(b.share), ZERO);
		expect(totalShare.toFixed(6)).toBe('1.000000');
	});
});
