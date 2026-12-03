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

declare const marketBenchmarkIdBrand: unique symbol;
export type MarketBenchmarkId = string & {
	readonly [marketBenchmarkIdBrand]: true;
};
export type AvailableBenchmarkId = 'CDI' | 'SELIC' | 'IPCA' | MarketBenchmarkId;

const MARKET_BENCHMARK_ID_PATTERN = /^[!-~]{1,32}$/;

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
 * currently available benchmark in `BENCHMARK_REGISTRY` plus any `marketBenchmarks`.
 */
export function computeBenchmarkSeries(params: {
	dates: readonly IsoDate[];
	marketData?: MarketData;
	marketBenchmarks?: readonly BenchmarkDefinition[];
}): BenchmarkSeriesResult[] {
	const { dates, marketData = new MarketData(), marketBenchmarks = [] } = params;
	if (dates.length === 0) return [];

	const monthDuCache = new Map<string, number>();
	const definitions = [...BENCHMARK_REGISTRY, ...marketBenchmarks];

	const results: BenchmarkSeriesResult[] = [];
	for (const def of definitions) {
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
 * Validate, normalize (trim + uppercase), and brand a market benchmark symbol.
 */
export function toMarketBenchmarkId(raw: string): MarketBenchmarkId {
	const normalized = raw.trim().toUpperCase();
	if (!MARKET_BENCHMARK_ID_PATTERN.test(normalized)) {
		throw new Error(`Invalid market benchmark symbol: "${raw}"`);
	}
	return normalized as MarketBenchmarkId;
}

/**
 * Validate, normalize (trim + uppercase), and brand either a built-in BCB
 * benchmark ID (`CDI`, `SELIC`, `IPCA`) or a market benchmark symbol.
 */
export function toAvailableBenchmarkId(raw: string): AvailableBenchmarkId {
	const normalized = raw.trim().toUpperCase();
	if (normalized === 'CDI' || normalized === 'SELIC' || normalized === 'IPCA') {
		return normalized;
	}
	return toMarketBenchmarkId(normalized);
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
	const meta = {
		id: def.id,
		label: def.label,
		defaultVisible: def.defaultVisible
	};

	if (series.earliestDate === null) {
		return {
			...meta,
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
			...meta,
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
		...meta,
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
