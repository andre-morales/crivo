/**
 * Shared rate conversion and historical time-series lookup utilities.
 */
import Decimal from 'decimal.js';
import { d, type DecimalInput, ONE } from './decimal';

export const ANBIMA_BUSINESS_DAYS_PER_YEAR = new Decimal(252);
const MONTHS_PER_YEAR = new Decimal(12);

export interface PreparedSeries {
	rates: Map<string, Decimal>;
	sortedDates: string[];
	latestDate: string | null;
}

/**
 * Normalize an optional ReadonlyMap of raw rate strings/numbers into a Decimal map
 * paired with its ascending sorted date keys for fast fallback lookups.
 */
export function prepareSeries(raw?: ReadonlyMap<string, DecimalInput>): PreparedSeries {
	const rates = new Map<string, Decimal>();
	if (!raw) {
		return { rates, sortedDates: [], latestDate: null };
	}

	for (const [date, value] of raw.entries()) {
		rates.set(date, d(value));
	}

	const sortedDates = [...rates.keys()].sort();
	const latestDate = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
	return { rates, sortedDates, latestDate };
}

/**
 * Find the most recent rate on or before `targetDate` using binary search on `sortedDates`.
 * Returns `null` if no historical observation exists on or before `targetDate`.
 */
export function findLatestRateOnOrBefore(
	series: PreparedSeries,
	targetDate: string
): Decimal | null {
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
 * Convert an annual rate fraction (e.g. `0.115`) into its ANBIMA 252-day daily equivalent:
 * `(1 + R)^(1/252) - 1`.
 */
export function annualToDailyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR)).minus(ONE);
}

/**
 * Convert an annual rate fraction (e.g. `0.045`) into its monthly compound equivalent:
 * `(1 + R)^(1/12) - 1`.
 */
export function annualToMonthlyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(MONTHS_PER_YEAR)).minus(ONE);
}
