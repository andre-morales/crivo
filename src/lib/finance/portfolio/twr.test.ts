import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { calculateFixedIncomeCurve, CurveCursor } from '../assets/fixed-income/curve';
import { d, ONE, ZERO } from '#lib/utils/decimal';
import { MarketData } from '../market-data';
import { calculatePortfolioPerformance } from './twr';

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
		const cursor = new CurveCursor({
			terms,
			transactions,
			maxDate: toIsoDate('2025-03-03')
		});
		const sampled = [toIsoDate('2025-01-02'), toIsoDate('2025-02-03'), toIsoDate('2025-03-03')].map(
			(date) => cursor.sampleAt(date)
		);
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
		expect(perf!.levels.curve.gross[lastIdx].toFixed(6)).toBe(
			singleDepositPerf!.levels.curve.gross[singleLast].toFixed(6)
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
		expect(perf!.levels.curve.gross[0].eq(ONE)).toBe(true);
		// Positive total return (> 0.5% dividend + ~1% bond accrual)
		expect(perf!.levels.curve.gross[lastIdx].gt('1.008')).toBe(true);
		expect(perf!.levels.curve.net[lastIdx].lt(perf!.levels.curve.gross[lastIdx])).toBe(true);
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
		expect(perf!.levels.market.gross[lastIdx].toFixed(4)).toBe('1.1200');
		expect(perf!.levels.market.gross[lastIdx].gt(perf!.levels.curve.gross[lastIdx])).toBe(true);

		// Day 181 (2025-07-02) drops IR bracket from 22.5% to 20.0%
		const day180Idx = perf!.dates.indexOf(toIsoDate('2025-07-01'));
		const day181Idx = perf!.dates.indexOf(toIsoDate('2025-07-02'));
		expect(day180Idx).toBeGreaterThan(0);
		expect(day181Idx).toBe(day180Idx + 1);
		const stepPct = perf!.levels.curve.net[day181Idx]
			.div(perf!.levels.curve.net[day180Idx])
			.minus(ONE);
		expect(stepPct.gt('0.001')).toBe(true);
	});

	it('handles Fundo come-cotas tax withdrawals in gross TWR and falls back to cost basis when unquoted', () => {
		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'FUNDO',
					taxRegime: 'FUND_LONG',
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
							type: 'COME_COTAS',
							date: toIsoDate('2025-05-30'),
							quantity: d('2'),
							grossAmount: ZERO,
							taxAmount: d('220')
						}
					],
					marketValuations: [
						{ date: toIsoDate('2025-05-30'), unitPrice: d('110') },
						{ date: toIsoDate('2025-06-02'), unitPrice: d('110') }
					]
				}
			],
			asOfDate: toIsoDate('2025-06-02')
		});

		expect(perf).not.toBeNull();
		expect(perf!.hasMarketData).toBe(true);
		const lastIdx = perf!.dates.length - 1;
		// Gross TWR treats come-cotas (R$ 220) as a tax withdrawal so 100->110 quota growth stays +10% gross
		expect(perf!.levels.curve.gross[lastIdx].toFixed(4)).toBe('1.1000');
		expect(perf!.levels.curve.net[lastIdx].lt(perf!.levels.curve.gross[lastIdx])).toBe(true);
	});

	it('adjusts pre-split variable income quotes across subsequent SPLIT events', () => {
		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'ACAO',
					taxRegime: 'EXEMPT',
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
							type: 'SPLIT',
							date: toIsoDate('2025-01-06'),
							grossAmount: ZERO,
							splitRatio: d('2')
						}
					],
					// Only pre-split quote exists; post-split quantity doubles to 200 so unit price must halve to 50
					marketValuations: [{ date: toIsoDate('2025-01-02'), unitPrice: d('100') }]
				}
			],
			asOfDate: toIsoDate('2025-01-07')
		});

		expect(perf).not.toBeNull();
		const lastIdx = perf!.dates.length - 1;
		expect(perf!.levels.market.gross[lastIdx].toFixed(4)).toBe('1.0000');
	});

	it('propagates isPortfolioEstimated when RF estimation flips on the exact maturity day', () => {
		const cdiRates = new Map([[toIsoDate('2025-01-03'), d('0.0005')]]);
		// 2025-01-06 is missing from CDI rates and is also the MATURITY date closing all open lots
		const perf = calculatePortfolioPerformance({
			assets: [
				{
					assetId: 1,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'EXEMPT',
					terms: { indexer: 'CDI_PCT', rate: d('1.00') },
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('10'),
							grossAmount: d('10000')
						},
						{
							id: 2,
							type: 'MATURITY',
							date: toIsoDate('2025-01-06'),
							grossAmount: d('10010')
						}
					],
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-01-07'),
			marketData: new MarketData({ dailyRates: { CDI: cdiRates } })
		});

		expect(perf).not.toBeNull();
		expect(perf!.isPortfolioEstimated).toBe(true);
	});
});
