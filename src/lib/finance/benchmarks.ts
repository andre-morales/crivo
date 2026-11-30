/**
 * Benchmark registry and cumulative wealth-index engine for comparing portfolio
 * performance against Brazilian market indices (CDI, Selic, IPCA) with stubs
 * prepared for external equity/REIT indices (IBOV, IFIX, S&P 500).
 */
import type Decimal from 'decimal.js';
import { formatIsoDate, type IsoDate, parseIsoDate } from '#lib/utils/date';
import { ONE, ZERO } from './decimal';
import { businessDaysInMonth, listBusinessDays } from './fixed-income/calendar';
import { MarketData } from './market-data';
import { annualToDailyRate, annualToMonthlyRate, type RateSeries } from './rates';

export type AvailableBenchmarkId = 'CDI' | 'SELIC' | 'IPCA' | 'IBOV' | 'IFIX' | 'IVVB11';

export interface BenchmarkDefinition {
	id: AvailableBenchmarkId;
	label: string;
	source: 'BCB_DAILY_RATE' | 'BCB_MONTHLY_RATE' | 'EXTERNAL_PRICE';
	defaultVisible: boolean;
}

export const BENCHMARK_REGISTRY: readonly BenchmarkDefinition[] = [
	{
		id: 'CDI',
		label: 'CDI',
		source: 'BCB_DAILY_RATE',
		defaultVisible: true
	},
	{
		id: 'IPCA',
		label: 'IPCA',
		source: 'BCB_MONTHLY_RATE',
		defaultVisible: true
	},
	{
		id: 'SELIC',
		label: 'Selic',
		source: 'BCB_DAILY_RATE',
		defaultVisible: false
	},
	{
		id: 'IBOV',
		label: 'IBOV',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	},
	{
		id: 'IFIX',
		label: 'IFIX',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	},
	{
		id: 'IVVB11',
		label: 'IVVB11',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	}
];

export interface BenchmarkSeriesResult {
	id: AvailableBenchmarkId;
	label: string;
	defaultVisible: boolean;
	hasData: boolean;
	levels: Decimal[];
	isEstimated: boolean;
	dataAvailableUntil: IsoDate | null;
}

/**
 * Compute cumulative wealth-index levels (starting at 1 on `dates[0]`) for every
 * currently available benchmark in `BENCHMARK_REGISTRY`.
 */
export function computeBenchmarkSeries(params: {
	dates: readonly IsoDate[];
	marketData?: MarketData;
}): BenchmarkSeriesResult[] {
	const { dates, marketData = new MarketData() } = params;
	if (dates.length === 0) return [];

	const monthDuCache = new Map<string, number>();

	const results: BenchmarkSeriesResult[] = [];
	for (const def of BENCHMARK_REGISTRY) {
		if (def.id === 'CDI') {
			results.push(
				buildDailyRateBenchmark(
					def,
					dates,
					marketData.getDailyIndex('CDI'),
					marketData.getAssumption('CDI')
				)
			);
		} else if (def.id === 'SELIC') {
			results.push(
				buildDailyRateBenchmark(
					def,
					dates,
					marketData.getDailyIndex('SELIC'),
					marketData.getAssumption('SELIC')
				)
			);
		} else if (def.id === 'IPCA') {
			results.push(
				buildIpcaBenchmark(
					def,
					dates,
					marketData.getMonthlyIndex('IPCA'),
					marketData.getAssumption('IPCA'),
					monthDuCache
				)
			);
		} else {
			results.push(buildPriceLevelBenchmark(def, dates, marketData.getBenchmark(def.id)));
		}
	}

	return results;
}

/**
 * Build cumulative wealth-index levels for a daily-rate benchmark (CDI or Selic)
 * compounding over ANBIMA business days between consecutive sample dates.
 */
function buildDailyRateBenchmark(
	def: BenchmarkDefinition,
	dates: readonly IsoDate[],
	series: RateSeries,
	assumptionAnnual: Decimal | null
): BenchmarkSeriesResult {
	const fallbackDaily = assumptionAnnual !== null ? annualToDailyRate(assumptionAnnual) : ZERO;
	const levels: Decimal[] = [ONE];
	let level = ONE;
	let isEstimated = false;

	for (let i = 1; i < dates.length; i++) {
		const businessDays = listBusinessDays(dates[i - 1], dates[i]);
		for (const dayIso of businessDays) {
			let dailyRate = series.get(dayIso);
			if (dailyRate === undefined) {
				isEstimated = true;
				dailyRate = series.latestOnOrBefore(dayIso) ?? fallbackDaily;
			}
			level = level.times(ONE.plus(dailyRate));
		}
		levels.push(level);
	}

	return {
		id: def.id,
		label: def.label,
		defaultVisible: def.defaultVisible,
		hasData: true,
		levels,
		isEstimated,
		dataAvailableUntil: series.latestDate
	};
}

/**
 * Build cumulative wealth-index levels for IPCA by pro-rating official monthly
 * observations over ANBIMA business days and extrapolating unpublished months
 * using the configured annual IPCA assumption.
 */
function buildIpcaBenchmark(
	def: BenchmarkDefinition,
	dates: readonly IsoDate[],
	series: RateSeries,
	assumptionAnnual: Decimal | null,
	monthDuCache: Map<string, number>
): BenchmarkSeriesResult {
	const assumptionMonthly =
		assumptionAnnual !== null ? annualToMonthlyRate(assumptionAnnual) : null;
	const levels: Decimal[] = [ONE];
	let level = ONE;
	let isEstimated = false;

	for (let i = 1; i < dates.length; i++) {
		const businessDays = listBusinessDays(dates[i - 1], dates[i]);
		for (const dayIso of businessDays) {
			const { year, month } = parseIsoDate(dayIso);
			const monthKey = formatIsoDate(year, month, 1);
			const duInMonth = getCachedMonthBusinessDays(year, month, monthKey, monthDuCache);

			let monthlyRate = series.get(monthKey);
			if (monthlyRate === undefined) {
				isEstimated = true;
				monthlyRate = assumptionMonthly ?? series.latestOnOrBefore(monthKey) ?? ZERO;
			}

			const dailyFactor = ONE.plus(monthlyRate).pow(ONE.div(duInMonth));
			level = level.times(dailyFactor);
		}
		levels.push(level);
	}

	return {
		id: def.id,
		label: def.label,
		defaultVisible: def.defaultVisible,
		hasData: true,
		levels,
		isEstimated,
		dataAvailableUntil: series.latestDate
	};
}

/**
 * Build cumulative wealth-index levels for an external price-level benchmark
 * (e.g. IBOV, IVVB11) by normalizing closing prices to 1 on `dates[0]` and carrying
 * forward the latest known close over non-trading days. Returns `hasData: false`
 * when no prices are cached yet.
 */
function buildPriceLevelBenchmark(
	def: BenchmarkDefinition,
	dates: readonly IsoDate[],
	series: RateSeries
): BenchmarkSeriesResult {
	if (series.earliestDate === null) {
		return {
			id: def.id,
			label: def.label,
			defaultVisible: def.defaultVisible,
			hasData: false,
			levels: [],
			isEstimated: false,
			dataAvailableUntil: null
		};
	}

	const firstAvailableDate = series.earliestDate;
	const basePrice = series.latestOnOrBefore(dates[0]) ?? series.get(firstAvailableDate)!;
	if (basePrice.lte(ZERO)) {
		return {
			id: def.id,
			label: def.label,
			defaultVisible: def.defaultVisible,
			hasData: false,
			levels: [],
			isEstimated: false,
			dataAvailableUntil: null
		};
	}

	let isEstimated = dates[0] < firstAvailableDate;
	const levels: Decimal[] = [];

	for (const dateIso of dates) {
		const price = series.latestOnOrBefore(dateIso);
		if (!price) {
			isEstimated = true;
			levels.push(ONE);
		} else {
			if (series.latestDate && dateIso > series.latestDate) {
				isEstimated = true;
			}
			levels.push(price.div(basePrice));
		}
	}

	return {
		id: def.id,
		label: def.label,
		defaultVisible: def.defaultVisible,
		hasData: true,
		levels,
		isEstimated,
		dataAvailableUntil: series.latestDate
	};
}

/**
 * Look up or compute the total ANBIMA business days in `(year, month)`.
 */
function getCachedMonthBusinessDays(
	year: number,
	month: number,
	monthKey: string,
	cache: Map<string, number>
): number {
	const cached = cache.get(monthKey);
	if (cached !== undefined) return cached;
	const count = businessDaysInMonth(year, month);
	cache.set(monthKey, count);
	return count;
}
