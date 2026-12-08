import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { toMarketBenchmarkId } from './benchmarks';
import { d } from '#lib/utils/decimal';
import type { MarketBenchmarkId } from './interfaces';
import { MarketData } from './market-data';
import { RateSeries } from './rates';

describe('MarketData', () => {
	it('defaults to empty RateSeries and null assumptions when constructed without arguments', () => {
		const md = new MarketData();

		expect(md.getDailyIndex('CDI').latestDate).toBeNull();
		expect(md.getDailyIndex('SELIC').latestDate).toBeNull();
		expect(md.getMonthlyIndex('IPCA').latestDate).toBeNull();
		expect(md.getBenchmark(toMarketBenchmarkId('^BVSP')).latestDate).toBeNull();
		expect(md.getBenchmark(toMarketBenchmarkId('XFIX11.SA')).latestDate).toBeNull();
		expect(md.getBenchmark(toMarketBenchmarkId('IVVB11.SA')).latestDate).toBeNull();
		expect(md.getAssumption('CDI')).toBeNull();
		expect(md.getAssumption('SELIC')).toBeNull();
		expect(md.getAssumption('IPCA')).toBeNull();
	});

	it('normalizes raw maps and assumptions while reusing pre-built RateSeries instances', () => {
		const prebuiltCdi = new RateSeries(new Map([[toIsoDate('2025-01-02'), d('0.0004')]]));
		const ibovId = toMarketBenchmarkId('^BVSP');
		const md = new MarketData({
			dailyRates: { CDI: prebuiltCdi },
			monthlyRates: { IPCA: new Map([[toIsoDate('2025-01-01'), d('0.005')]]) },
			assumptions: { CDI: d('0.115'), IPCA: d('0.045') },
			benchmarkPrices: new Map([[ibovId, new Map([[toIsoDate('2025-01-02'), d('120000')]])]])
		});

		expect(md.getDailyIndex('CDI')).toBe(prebuiltCdi);
		expect(md.getDailyIndex('SELIC').latestDate).toBeNull();
		expect(md.getMonthlyIndex('IPCA').get(toIsoDate('2025-01-01'))?.toFixed()).toBe('0.005');
		expect(md.getBenchmark(ibovId).get(toIsoDate('2025-01-02'))?.toFixed()).toBe('120000');
		expect(md.getAssumption('CDI')?.toFixed()).toBe('0.115');
		expect(md.getAssumption('SELIC')).toBeNull();
		expect(md.getAssumption('IPCA')?.toFixed()).toBe('0.045');
	});

	it('supports Map-based benchmarkPrices with branded market benchmark IDs', () => {
		const imabId = toMarketBenchmarkId('IMAB11.SA');
		const unknownId = toMarketBenchmarkId('B5P211.SA');
		const md = new MarketData({
			benchmarkPrices: new Map<
				MarketBenchmarkId,
				Map<ReturnType<typeof toIsoDate>, ReturnType<typeof d>>
			>([[imabId, new Map([[toIsoDate('2025-01-02'), d('105.50')]])]])
		});

		expect(md.getBenchmark(imabId).get(toIsoDate('2025-01-02'))?.toFixed()).toBe('105.5');
		expect(md.getBenchmark(unknownId).latestDate).toBeNull();
	});
});
