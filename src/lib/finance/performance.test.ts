import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ONE } from './decimal';
import { calculateFixedIncomeCurve, sampleFixedIncomeCurve } from './fixed-income/curve';
import { calculatePortfolioPerformance } from './performance';

describe('portfolio performance (TWR)', () => {
	it('matches calculateFixedIncomeCurve on the final date and ignores mid-period deposits', () => {
		const terms = { indexer: 'PRE' as const, rate: d('0.12') };
		const transactions = [
			{
				id: 1,
				type: 'BUY' as const,
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'BUY' as const,
				date: toIsoDate('2025-02-03'),
				quantity: d('20'),
				grossAmount: d('20000')
			}
		];

		const direct = calculateFixedIncomeCurve({
			terms,
			transactions,
			asOfDate: toIsoDate('2025-03-03')
		});
		const sampled = sampleFixedIncomeCurve({
			terms,
			transactions,
			dates: [toIsoDate('2025-01-02'), toIsoDate('2025-02-03'), toIsoDate('2025-03-03')]
		});
		expect(sampled[sampled.length - 1].totalCurveValue.toFixed(6)).toBe(
			direct.totalCurveValue.toFixed(6)
		);

		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'REGRESSIVE_RF',
					terms,
					transactions,
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-03-03')
		});

		expect(perf).not.toBeNull();
		const lastIdx = perf!.dates.length - 1;
		// Pure 12% PRE return without deposit dilution (should match a single-deposit 10k bond)
		const singleDepositPerf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'REGRESSIVE_RF',
					terms,
					transactions: [transactions[0]],
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-03-03')
		});
		const singleLast = singleDepositPerf!.dates.length - 1;
		expect(perf!.curveGrossLevels[lastIdx].toFixed(6)).toBe(
			singleDepositPerf!.curveGrossLevels[singleLast].toFixed(6)
		);
	});

	it('includes dividends in Total Return TWR and handles RF coupons without dipping', () => {
		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'FII',
					taxRegime: 'FII',
					terms: null,
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('100'),
							grossAmount: d('10000')
						},
						{
							id: 2,
							type: 'DIVIDEND',
							date: toIsoDate('2025-01-15'),
							grossAmount: d('100')
						}
					],
					marketValuations: []
				},
				{
					assetId: 2,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'REGRESSIVE_RF',
					terms: { indexer: 'PRE', rate: d('0.12') },
					transactions: [
						{
							id: 3,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('10'),
							grossAmount: d('10000')
						},
						{
							id: 4,
							type: 'COUPON',
							date: toIsoDate('2025-01-20'),
							grossAmount: d('200'),
							taxAmount: d('45')
						}
					],
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-01-31')
		});

		expect(perf).not.toBeNull();
		const lastIdx = perf!.dates.length - 1;
		expect(perf!.curveGrossLevels[0].eq(ONE)).toBe(true);
		// Positive total return (> 0.5% dividend + ~1% bond accrual)
		expect(perf!.curveGrossLevels[lastIdx].gt('1.008')).toBe(true);
		expect(perf!.curveNetLevels[lastIdx].lt(perf!.curveGrossLevels[lastIdx])).toBe(true);
		expect(perf!.hasMarketData).toBe(false);
	});

	it('separates marketLevels when RF market valuations exist and reflects IR step-down at day 181', () => {
		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'REGRESSIVE_RF',
					terms: { indexer: 'PRE', rate: d('0.12') },
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('10'),
							grossAmount: d('10000')
						}
					],
					marketValuations: [{ date: toIsoDate('2025-07-05'), unitPrice: d('1120') }]
				}
			],
			asOfDate: toIsoDate('2025-07-05')
		});

		expect(perf).not.toBeNull();
		expect(perf!.hasMarketData).toBe(true);
		const lastIdx = perf!.dates.length - 1;
		expect(perf!.marketGrossLevels[lastIdx].toFixed(4)).toBe('1.1200');
		expect(perf!.marketGrossLevels[lastIdx].gt(perf!.curveGrossLevels[lastIdx])).toBe(true);

		// Day 181 (2025-07-02) drops IR bracket from 22.5% to 20.0%
		const day180Idx = perf!.dates.indexOf(toIsoDate('2025-07-01'));
		const day181Idx = perf!.dates.indexOf(toIsoDate('2025-07-02'));
		expect(day180Idx).toBeGreaterThan(0);
		expect(day181Idx).toBe(day180Idx + 1);
		const stepPct = perf!.curveNetLevels[day181Idx].div(perf!.curveNetLevels[day180Idx]).minus(ONE);
		expect(stepPct.gt('0.001')).toBe(true);
	});
});
