import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { type BenchmarkDefinition, toMarketBenchmarkId } from '../benchmarks';
import { d, ZERO } from '#lib/utils/decimal';
import { MarketData } from '../market-data';
import { calculatePortfolioComparison } from './comparison';

describe('portfolio comparison & shadow portfolio', () => {
	it('computes exact R$ wealth, cumulative invested, and shadow values across staggered aportes', () => {
		const imabId = toMarketBenchmarkId('IMAB11.SA');
		const uncachedId = toMarketBenchmarkId('B5P211.SA');
		const marketBenchmarks: BenchmarkDefinition[] = [
			{ id: imabId, label: 'IMAB11.SA', source: 'EXTERNAL_PRICE', defaultVisible: false },
			{ id: uncachedId, label: 'B5P211.SA', source: 'EXTERNAL_PRICE', defaultVisible: false }
		];

		// 2025-01-02 (Thu) -> 2025-01-03 (Fri) -> 2025-01-06 (Mon)
		const imabPrices = new Map([
			[toIsoDate('2025-01-02'), d('100')],
			[toIsoDate('2025-01-03'), d('110')],
			[toIsoDate('2025-01-06'), d('120')]
		]);

		const cmp = calculatePortfolioComparison({
			assets: [
				{
					assetId: 1,
					assetClass: 'ETF',
					taxRegime: 'EQUITY',
					terms: null,
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('100'),
							unitPrice: d('100'),
							grossAmount: d('10000')
						},
						{
							id: 2,
							type: 'BUY',
							date: toIsoDate('2025-01-03'),
							quantity: d('50'),
							unitPrice: d('100'),
							grossAmount: d('5000')
						}
					],
					marketValuations: [
						{ date: toIsoDate('2025-01-02'), unitPrice: d('100') },
						{ date: toIsoDate('2025-01-03'), unitPrice: d('102') },
						{ date: toIsoDate('2025-01-06'), unitPrice: d('110') }
					]
				}
			],
			asOfDate: toIsoDate('2025-01-06'),
			marketData: new MarketData({ benchmarkPrices: new Map([[imabId, imabPrices]]) }),
			marketBenchmarks
		});

		expect(cmp).not.toBeNull();
		expect(cmp!.dates).toEqual(['2025-01-02', '2025-01-03', '2025-01-06']);
		// Day 0: 10,000; Day 1: 150 * 102 = 15,300; Day 2: 150 * 110 = 16,500
		expect(cmp!.values.market.gross.map((v) => v.toFixed(2))).toEqual([
			'10000.00',
			'15300.00',
			'16500.00'
		]);
		expect(cmp!.cumulativeInvested.gross.map((v) => v.toFixed(2))).toEqual([
			'10000.00',
			'15000.00',
			'15000.00'
		]);

		const imabSeries = cmp!.benchmarks.find((b) => b.id === imabId)!;
		expect(imabSeries.hasData).toBe(true);
		// Day 0: 10k; Day 1: 10k * 1.1 + 5k = 16k; Day 2: 16k * (120/110) = 17454.545455
		expect(imabSeries.shadow.gross.values.map((v) => v.toFixed(2))).toEqual([
			'10000.00',
			'16000.00',
			'17454.55'
		]);
		expect(imabSeries.shadow.gross.profit?.toFixed(2)).toBe('2454.55');
		// Exact profit identity when no shortfall occurred
		expect(
			imabSeries.shadow.gross.values[2].minus(cmp!.cumulativeInvested.gross[2]).toFixed(2)
		).toBe('2454.55');

		const uncached = cmp!.benchmarks.find((b) => b.id === uncachedId)!;
		expect(uncached.hasData).toBe(false);
		expect(uncached.shadow.gross.values).toEqual([]);
		expect(uncached.shadow.net.values).toEqual([]);
		expect(uncached.shadow.gross.profit).toBeNull();
		expect(uncached.shadow.net.profit).toBeNull();
	});

	it('separates gross and net shadow series on taxed withdrawals and tracks shortfall accurately', () => {
		const ibovId = toMarketBenchmarkId('^BVSP');
		const marketBenchmarks: BenchmarkDefinition[] = [
			{ id: ibovId, label: '^BVSP', source: 'EXTERNAL_PRICE', defaultVisible: false }
		];

		// Buy 10k on 2025-01-02; receive R$ 200 coupon (R$ 45 tax) on 2025-01-03
		const ibovTaxedPrices = new Map([
			[toIsoDate('2025-01-02'), d('100')],
			[toIsoDate('2025-01-03'), d('100')],
			[toIsoDate('2025-01-06'), d('110')]
		]);

		const taxedCmp = calculatePortfolioComparison({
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
						},
						{
							id: 2,
							type: 'COUPON',
							date: toIsoDate('2025-01-03'),
							grossAmount: d('200'),
							taxAmount: d('45')
						}
					],
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-01-06'),
			marketData: new MarketData({ benchmarkPrices: new Map([[ibovId, ibovTaxedPrices]]) }),
			marketBenchmarks
		})!;

		// Net withdrawal kept 45 reais more inside the shadow portfolio (9,845 vs 9,800) before +10% growth
		const ibovTaxed = taxedCmp.benchmarks.find((b) => b.id === ibovId)!;
		expect(taxedCmp.cumulativeInvested.gross[2].toFixed(2)).toBe('9800.00');
		expect(taxedCmp.cumulativeInvested.net[2].toFixed(2)).toBe('9845.00');
		expect(ibovTaxed.shadow.gross.values[2].toFixed(2)).toBe('10780.00');
		expect(ibovTaxed.shadow.net.values[2].toFixed(2)).toBe('10829.50');
		expect(ibovTaxed.shadow.gross.profit?.toFixed(2)).toBe('980.00');
		expect(ibovTaxed.shadow.net.profit?.toFixed(2)).toBe('984.50');

		// Over-withdrawal scenario: buy 10k, real portfolio grows +20% and sells all 12k while benchmark grew +10%
		const shortfallCmp = calculatePortfolioComparison({
			assets: [
				{
					assetId: 1,
					assetClass: 'ETF',
					taxRegime: 'EXEMPT',
					terms: null,
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2025-01-02'),
							quantity: d('100'),
							unitPrice: d('100'),
							grossAmount: d('10000')
						},
						{
							id: 2,
							type: 'SELL',
							date: toIsoDate('2025-01-06'),
							quantity: d('100'),
							unitPrice: d('120'),
							grossAmount: d('12000')
						}
					],
					marketValuations: [{ date: toIsoDate('2025-01-06'), unitPrice: d('120') }]
				}
			],
			asOfDate: toIsoDate('2025-01-06'),
			marketData: new MarketData({ benchmarkPrices: new Map([[ibovId, ibovTaxedPrices]]) }),
			marketBenchmarks
		})!;

		const ibovShortfall = shortfallCmp.benchmarks.find((b) => b.id === ibovId)!;
		// Shadow only reached 11,000 before the 12,000 redemption -> clamps to 0, profit is exact +1,000
		expect(ibovShortfall.shadow.gross.values[2].eq(ZERO)).toBe(true);
		expect(ibovShortfall.shadow.gross.profit?.toFixed(2)).toBe('1000.00');
		// Portfolio profit = 0 - (-2,000) = +2,000 -> Carteira vs. Índice = +1,000
		const lastIdx = shortfallCmp.dates.length - 1;
		const portfolioProfit = shortfallCmp.values.market.gross[lastIdx].minus(
			shortfallCmp.cumulativeInvested.gross[lastIdx]
		);
		expect(portfolioProfit.toFixed(2)).toBe('2000.00');
		expect(portfolioProfit.minus(ibovShortfall.shadow.gross.profit!).toFixed(2)).toBe('1000.00');
	});

	it('computes shadow portfolios before downsampling so mid-stride aportes are preserved', () => {
		const imabId = toMarketBenchmarkId('IMAB11.SA');
		const marketBenchmarks: BenchmarkDefinition[] = [
			{ id: imabId, label: 'IMAB11.SA', source: 'EXTERNAL_PRICE', defaultVisible: false }
		];

		// Timeline > 300 points (~18 months: 2024-01-02 -> 2025-07-01)
		// Add a second BUY on 2024-01-04 (an index dropped by stride-5 downsampling!)
		const imabPrices = new Map([
			[toIsoDate('2024-01-02'), d('100')],
			[toIsoDate('2024-01-04'), d('100')],
			[toIsoDate('2025-07-01'), d('150')]
		]);

		const cmp = calculatePortfolioComparison({
			assets: [
				{
					assetId: 1,
					assetClass: 'RENDA_FIXA',
					taxRegime: 'EXEMPT',
					terms: { indexer: 'PRE', rate: d('0.10') },
					transactions: [
						{
							id: 1,
							type: 'BUY',
							date: toIsoDate('2024-01-02'),
							quantity: d('10'),
							grossAmount: d('10000')
						},
						{
							id: 2,
							type: 'BUY',
							date: toIsoDate('2024-01-04'),
							quantity: d('5'),
							grossAmount: d('5000')
						}
					],
					marketValuations: []
				}
			],
			asOfDate: toIsoDate('2025-07-01'),
			marketData: new MarketData({ benchmarkPrices: new Map([[imabId, imabPrices]]) }),
			marketBenchmarks
		})!;

		expect(cmp.dates).not.toContain('2024-01-04');
		const n = cmp.dates.length;
		expect(cmp.values.curve.gross).toHaveLength(n);
		expect(cmp.cumulativeInvested.gross).toHaveLength(n);
		expect(cmp.cumulativeInvested.gross[n - 1].toFixed(2)).toBe('15000.00');

		const imab = cmp.benchmarks.find((b) => b.id === imabId)!;
		expect(imab.shadow.gross.values).toHaveLength(n);
		// Full 15,000 grew 1.5x -> 22,500 (proving 2024-01-04 deposit was NOT skipped by downsampling)
		expect(imab.shadow.gross.values[n - 1].toFixed(2)).toBe('22500.00');
		expect(imab.shadow.gross.profit?.toFixed(2)).toBe('7500.00');
	});
});
