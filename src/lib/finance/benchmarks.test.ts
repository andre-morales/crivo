import { describe, expect, it } from 'vitest';
import { BENCHMARK_REGISTRY, computeBenchmarkSeries } from './benchmarks';
import { ONE } from './decimal';

describe('benchmarks engine', () => {
	it('registers CDI, SELIC, IPCA as AVAILABLE and IBOV, IFIX, SP500 as STUB', () => {
		const available = BENCHMARK_REGISTRY.filter((b) => b.status === 'AVAILABLE').map((b) => b.id);
		const stubs = BENCHMARK_REGISTRY.filter((b) => b.status === 'STUB').map((b) => b.id);

		expect(available).toEqual(['CDI', 'IPCA', 'SELIC']);
		expect(stubs).toEqual(['IBOV', 'IFIX', 'SP500']);
	});

	it('compounds CDI and SELIC over business days and stays flat on weekends', () => {
		const cdi = new Map<string, string>([
			['2025-01-03', '0.0005'],
			['2025-01-06', '0.0005']
		]);
		const selic = new Map<string, string>([
			['2025-01-03', '0.00051'],
			['2025-01-06', '0.00051']
		]);

		const series = computeBenchmarkSeries({
			dates: ['2025-01-02', '2025-01-03', '2025-01-04', '2025-01-06'],
			indexRates: { dailyRates: { CDI: cdi, SELIC: selic } }
		});

		expect(series.map((s) => s.id)).toEqual(['CDI', 'IPCA', 'SELIC']);

		const cdiRes = series.find((s) => s.id === 'CDI')!;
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
	});

	it('pro-rates official IPCA and extrapolates unpublished months using assumption', () => {
		// October 2026 has official IPCA = 0.5%; November 2026 is unpublished -> uses 4.5% a.a. assumption
		const ipca = new Map<string, string>([['2026-10-01', '0.005']]);

		const series = computeBenchmarkSeries({
			dates: ['2026-10-01', '2026-10-30', '2026-11-26'],
			indexRates: { monthlyRates: { IPCA: ipca } },
			assumptions: { IPCA: '0.045' }
		});

		const ipcaRes = series.find((s) => s.id === 'IPCA')!;
		expect(ipcaRes.isEstimated).toBe(true);
		expect(ipcaRes.dataAvailableUntil).toBe('2026-10-01');
		expect(ipcaRes.levels[1].gt(ONE)).toBe(true);
		expect(ipcaRes.levels[2].gt(ipcaRes.levels[1])).toBe(true);
	});
});
