import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { BENCHMARK_REGISTRY, computeBenchmarkSeries } from './benchmarks';
import { d, ONE } from './decimal';
import { MarketData } from './market-data';

describe('benchmarks engine', () => {
	it('registers CDI, SELIC, IPCA, IBOV, IFIX, IVVB11 in BENCHMARK_REGISTRY', () => {
		expect(BENCHMARK_REGISTRY.map((b) => b.id)).toEqual([
			'CDI',
			'IPCA',
			'SELIC',
			'IBOV',
			'IFIX',
			'IVVB11'
		]);
	});

	it('compounds CDI and SELIC over business days and stays flat on weekends', () => {
		const cdi = new Map([
			[toIsoDate('2025-01-03'), d('0.0005')],
			[toIsoDate('2025-01-06'), d('0.0005')]
		]);
		const selic = new Map([
			[toIsoDate('2025-01-03'), d('0.00051')],
			[toIsoDate('2025-01-06'), d('0.00051')]
		]);

		const series = computeBenchmarkSeries({
			dates: [
				toIsoDate('2025-01-02'),
				toIsoDate('2025-01-03'),
				toIsoDate('2025-01-04'),
				toIsoDate('2025-01-06')
			],
			marketData: new MarketData({ dailyRates: { CDI: cdi, SELIC: selic } })
		});

		expect(series.map((s) => s.id)).toEqual(['CDI', 'IPCA', 'SELIC', 'IBOV', 'IFIX', 'IVVB11']);

		const cdiRes = series.find((s) => s.id === 'CDI')!;
		expect(cdiRes.hasData).toBe(true);
		expect(cdiRes.isEstimated).toBe(false);
		expect(cdiRes.dataAvailableUntil).toBe('2025-01-06');
		expect(cdiRes.levels[0].eq(ONE)).toBe(true);
		expect(cdiRes.levels[1].toFixed(6)).toBe('1.000500');
		// Saturday 2025-01-04 has no business days since Friday 2025-01-03
		expect(cdiRes.levels[2].eq(cdiRes.levels[1])).toBe(true);
		expect(cdiRes.levels[3].toFixed(8)).toBe('1.00100025');

		const selicRes = series.find((s) => s.id === 'SELIC')!;
		expect(selicRes.defaultVisible).toBe(false);
		expect(selicRes.levels[3].gt(cdiRes.levels[3])).toBe(true);

		const ibovEmpty = series.find((s) => s.id === 'IBOV')!;
		const ifixEmpty = series.find((s) => s.id === 'IFIX')!;
		const ivvbEmpty = series.find((s) => s.id === 'IVVB11')!;
		expect(ibovEmpty.hasData).toBe(false);
		expect(ibovEmpty.levels).toEqual([]);
		expect(ifixEmpty.hasData).toBe(false);
		expect(ifixEmpty.levels).toEqual([]);
		expect(ivvbEmpty.hasData).toBe(false);
		expect(ivvbEmpty.levels).toEqual([]);
	});

	it('pro-rates official IPCA and extrapolates unpublished months using assumption', () => {
		// October 2026 has official IPCA = 0.5%; November 2026 is unpublished -> uses 4.5% a.a. assumption
		const ipca = new Map([[toIsoDate('2026-10-01'), d('0.005')]]);

		const series = computeBenchmarkSeries({
			dates: [toIsoDate('2026-10-01'), toIsoDate('2026-10-30'), toIsoDate('2026-11-26')],
			marketData: new MarketData({
				monthlyRates: { IPCA: ipca },
				assumptions: { IPCA: d('0.045') }
			})
		});

		const ipcaRes = series.find((s) => s.id === 'IPCA')!;
		expect(ipcaRes.isEstimated).toBe(true);
		expect(ipcaRes.dataAvailableUntil).toBe('2026-10-01');
		expect(ipcaRes.levels[1].gt(ONE)).toBe(true);
		expect(ipcaRes.levels[2].gt(ipcaRes.levels[1])).toBe(true);
	});

	it('normalizes IBOV price levels when cached and omits IBOV when uncached', () => {
		const ibovPrices = new Map([
			[toIsoDate('2025-01-02'), d('120000')],
			[toIsoDate('2025-01-03'), d('126000')]
		]);

		const series = computeBenchmarkSeries({
			dates: [toIsoDate('2025-01-02'), toIsoDate('2025-01-03'), toIsoDate('2025-01-04')],
			marketData: new MarketData({ benchmarkPrices: { IBOV: ibovPrices } })
		});

		const ibovRes = series.find((s) => s.id === 'IBOV');
		expect(ibovRes).toBeDefined();
		expect(ibovRes!.hasData).toBe(true);
		expect(ibovRes!.defaultVisible).toBe(false);
		expect(ibovRes!.levels[0].eq(ONE)).toBe(true);
		expect(ibovRes!.levels[1].toFixed(4)).toBe('1.0500');
		// Weekend 2025-01-04 carries forward Friday's close and flags isEstimated
		expect(ibovRes!.levels[2].toFixed(4)).toBe('1.0500');
		expect(ibovRes!.isEstimated).toBe(true);

		const ivvbRes = series.find((s) => s.id === 'IVVB11');
		expect(ivvbRes?.hasData).toBe(false);
	});
});
