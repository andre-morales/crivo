/**
 * Shared rate conversion and historical time-series lookup utilities.
 */
import Decimal from 'decimal.js';
import { d, type DecimalInput, ONE } from './decimal';
import type { IsoDate } from '#lib/utils/date.ts';

export const ANBIMA_BUSINESS_DAYS_PER_YEAR = new Decimal(252);
const MONTHS_PER_YEAR = new Decimal(12);

/**
 * Immutable historical rate/price time-series backed by an exact-lookup map
 * and ascending sorted date keys for binary-search fallback queries.
 */
export class RateSeries {
	public readonly earliestDate: IsoDate | null;
	public readonly latestDate: IsoDate | null;
	private readonly rates: Map<IsoDate, Decimal>;
	private readonly sortedDates: IsoDate[];

	/**
	 * Normalize an optional ReadonlyMap of raw rate/price strings or numbers into
	 * a sorted, binary-searchable Decimal series.
	 */
	public constructor(raw?: ReadonlyMap<IsoDate, DecimalInput>) {
		this.rates = new Map<IsoDate, Decimal>();
		if (raw) {
			for (const [date, value] of raw.entries()) {
				this.rates.set(date, d(value));
			}
		}

		this.sortedDates = [...this.rates.keys()].sort();
		this.earliestDate = this.sortedDates.length > 0 ? this.sortedDates[0] : null;
		this.latestDate =
			this.sortedDates.length > 0 ? this.sortedDates[this.sortedDates.length - 1] : null;
	}

	/**
	 * Return the exact observation for `date`, or `undefined` if not present.
	 */
	public get(date: IsoDate): Decimal | undefined {
		return this.rates.get(date);
	}

	/**
	 * Find the most recent observation on or before `targetDate` using binary search.
	 * Returns `null` if no observation exists on or before `targetDate`.
	 */
	public latestOnOrBefore(targetDate: string): Decimal | null {
		if (this.sortedDates.length === 0) return null;

		let low = 0;
		let high = this.sortedDates.length - 1;
		let bestIdx = -1;

		while (low <= high) {
			const mid = (low + high) >> 1;
			if (this.sortedDates[mid] <= targetDate) {
				bestIdx = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}

		return bestIdx >= 0 ? (this.rates.get(this.sortedDates[bestIdx]) ?? null) : null;
	}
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
