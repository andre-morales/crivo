/**
 * Benchmark registry and cumulative wealth-index engine for comparing portfolio
 * performance against Brazilian market indices (CDI, Selic, IPCA) with stubs
 * prepared for external equity/REIT indices (IBOV, IFIX, S&P 500).
 */
import Decimal from 'decimal.js';
import { formatIsoDate, parseIsoDate } from '#lib/utils/date';
import { d, type DecimalInput, ONE, ZERO } from './decimal';
import { businessDaysInMonth, listBusinessDays } from './fixed-income/calendar';
import type { IndexRateLookup, ProjectionAssumptionsInput } from './fixed-income/curve';

const ANBIMA_BUSINESS_DAYS_PER_YEAR = new Decimal(252);
const MONTHS_PER_YEAR = new Decimal(12);

export type AvailableBenchmarkId = 'CDI' | 'SELIC' | 'IPCA';
export type StubBenchmarkId = 'IBOV' | 'IFIX' | 'SP500';
export type BenchmarkId = AvailableBenchmarkId | StubBenchmarkId;

export type BenchmarkDefinition =
	| {
			id: AvailableBenchmarkId;
			label: string;
			status: 'AVAILABLE';
			source: 'BCB_DAILY_RATE' | 'BCB_MONTHLY_RATE';
			defaultVisible: boolean;
	  }
	| {
			id: StubBenchmarkId;
			label: string;
			status: 'STUB';
			source: 'EXTERNAL_PRICE';
			defaultVisible: boolean;
	  };

export const BENCHMARK_REGISTRY: readonly BenchmarkDefinition[] = [
	{
		id: 'CDI',
		label: 'CDI',
		status: 'AVAILABLE',
		source: 'BCB_DAILY_RATE',
		defaultVisible: true
	},
	{
		id: 'IPCA',
		label: 'IPCA',
		status: 'AVAILABLE',
		source: 'BCB_MONTHLY_RATE',
		defaultVisible: true
	},
	{
		id: 'SELIC',
		label: 'Selic',
		status: 'AVAILABLE',
		source: 'BCB_DAILY_RATE',
		defaultVisible: false
	},
	{
		id: 'IBOV',
		label: 'IBOV',
		status: 'STUB',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	},
	{
		id: 'IFIX',
		label: 'IFIX',
		status: 'STUB',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	},
	{
		id: 'SP500',
		label: 'S&P 500',
		status: 'STUB',
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	}
];

export interface BenchmarkSeriesResult {
	id: AvailableBenchmarkId;
	label: string;
	defaultVisible: boolean;
	levels: Decimal[];
	isEstimated: boolean;
	dataAvailableUntil: string | null;
}

interface PreparedSeries {
	rates: Map<string, Decimal>;
	sortedDates: string[];
	latestDate: string | null;
}

/**
 * Compute cumulative wealth-index levels (starting at 1 on `dates[0]`) for every
 * currently available benchmark in `BENCHMARK_REGISTRY`.
 */
export function computeBenchmarkSeries(params: {
	dates: readonly string[];
	indexRates?: IndexRateLookup;
	assumptions?: ProjectionAssumptionsInput;
}): BenchmarkSeriesResult[] {
	const { dates, indexRates, assumptions = {} } = params;
	if (dates.length === 0) return [];

	const cdiSeries = prepareSeries(indexRates?.dailyRates?.CDI);
	const selicSeries = prepareSeries(indexRates?.dailyRates?.SELIC);
	const ipcaSeries = prepareSeries(indexRates?.monthlyRates?.IPCA);
	const monthDuCache = new Map<string, number>();

	const results: BenchmarkSeriesResult[] = [];
	for (const def of BENCHMARK_REGISTRY) {
		if (def.status !== 'AVAILABLE') continue;

		if (def.id === 'CDI') {
			results.push(buildDailyRateBenchmark(def, dates, cdiSeries, assumptions.CDI));
		} else if (def.id === 'SELIC') {
			results.push(buildDailyRateBenchmark(def, dates, selicSeries, assumptions.SELIC));
		} else {
			results.push(buildIpcaBenchmark(def, dates, ipcaSeries, assumptions.IPCA, monthDuCache));
		}
	}

	return results;
}

/**
 * Build cumulative wealth-index levels for a daily-rate benchmark (CDI or Selic)
 * compounding over ANBIMA business days between consecutive sample dates.
 */
function buildDailyRateBenchmark(
	def: BenchmarkDefinition & { id: AvailableBenchmarkId },
	dates: readonly string[],
	series: PreparedSeries,
	assumptionAnnual?: DecimalInput
): BenchmarkSeriesResult {
	const fallbackDaily =
		assumptionAnnual !== undefined ? annualToDailyRate(d(assumptionAnnual)) : ZERO;
	const levels: Decimal[] = [ONE];
	let level = ONE;
	let isEstimated = false;

	for (let i = 1; i < dates.length; i++) {
		const businessDays = listBusinessDays(dates[i - 1], dates[i]);
		for (const dayIso of businessDays) {
			let dailyRate = series.rates.get(dayIso);
			if (dailyRate === undefined) {
				isEstimated = true;
				dailyRate = findLatestRateOnOrBefore(series, dayIso) ?? fallbackDaily;
			}
			level = level.times(ONE.plus(dailyRate));
		}
		levels.push(level);
	}

	return {
		id: def.id,
		label: def.label,
		defaultVisible: def.defaultVisible,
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
	def: BenchmarkDefinition & { id: AvailableBenchmarkId },
	dates: readonly string[],
	series: PreparedSeries,
	assumptionAnnual: DecimalInput | undefined,
	monthDuCache: Map<string, number>
): BenchmarkSeriesResult {
	const assumptionMonthly =
		assumptionAnnual !== undefined ? annualToMonthlyRate(d(assumptionAnnual)) : null;
	const levels: Decimal[] = [ONE];
	let level = ONE;
	let isEstimated = false;

	for (let i = 1; i < dates.length; i++) {
		const businessDays = listBusinessDays(dates[i - 1], dates[i]);
		for (const dayIso of businessDays) {
			const { year, month } = parseIsoDate(dayIso);
			const monthKey = formatIsoDate(year, month, 1);
			const duInMonth = getCachedMonthBusinessDays(year, month, monthKey, monthDuCache);

			let monthlyRate = series.rates.get(monthKey);
			if (monthlyRate === undefined) {
				isEstimated = true;
				monthlyRate = assumptionMonthly ?? findLatestRateOnOrBefore(series, monthKey) ?? ZERO;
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

/**
 * Normalize an optional ReadonlyMap of raw rate strings into a sorted Decimal lookup.
 */
function prepareSeries(raw?: ReadonlyMap<string, DecimalInput>): PreparedSeries {
	const rates = new Map<string, Decimal>();
	if (!raw) return { rates, sortedDates: [], latestDate: null };

	for (const [date, value] of raw.entries()) {
		rates.set(date, d(value));
	}
	const sortedDates = [...rates.keys()].sort();
	const latestDate = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
	return { rates, sortedDates, latestDate };
}

/**
 * Binary-search the latest observation on or before `targetDate`.
 */
function findLatestRateOnOrBefore(series: PreparedSeries, targetDate: string): Decimal | null {
	const { sortedDates, rates } = series;
	if (sortedDates.length === 0) return null;

	let low = 0;
	let high = sortedDates.length - 1;
	let bestIdx = -1;

	while (low <= high) {
		const mid = (low + high) >> 1;
		if (sortedDates[mid] <= targetDate) {
			bestIdx = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}

	return bestIdx >= 0 ? (rates.get(sortedDates[bestIdx]) ?? null) : null;
}

/**
 * Convert an annual rate fraction into its ANBIMA 252-day daily equivalent.
 */
function annualToDailyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR)).minus(ONE);
}

/**
 * Convert an annual rate fraction into its monthly compound equivalent.
 */
function annualToMonthlyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(MONTHS_PER_YEAR)).minus(ONE);
}
