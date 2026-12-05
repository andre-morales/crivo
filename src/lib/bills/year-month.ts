import { type IsoDate, toIsoDate } from '#lib/utils/date';

declare const yearMonthBrand: unique symbol;

/**
 * Validated calendar year-month identifier formatted as `YYYY-MM`.
 */
export type YearMonth = string & {
	readonly [yearMonthBrand]: true;
};

/**
 * Validate and normalize a raw `YYYY-MM` reference month string.
 */
export function toYearMonth(raw: string): YearMonth {
	const trimmed = raw.trim();
	const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(trimmed);
	if (!match) {
		throw new Error(`Invalid YearMonth format: "${raw}" (expected YYYY-MM)`);
	}
	return `${match[1]}-${match[2]}` as YearMonth;
}

/**
 * Shift a `YearMonth` forward or backward by `deltaMonths` calendar months.
 */
export function addMonths(ym: YearMonth, deltaMonths: number): YearMonth {
	if (!Number.isInteger(deltaMonths)) {
		throw new Error(`Month delta must be an integer, got ${deltaMonths}`);
	}

	const { year, month } = parseYearMonth(ym);
	const totalMonths = year * 12 + (month - 1) + deltaMonths;
	const nextYear = Math.floor(totalMonths / 12);
	const nextMonth = (totalMonths % 12) + 1;

	return formatIsoYearMonth(nextYear, nextMonth);
}

/**
 * Suggest the billing reference month for a purchase date given an optional card closing day.
 */
export function suggestReferenceMonth(purchaseDate: IsoDate, closingDay: number | null): YearMonth {
	const [yearPart, monthPart, dayPart] = purchaseDate.split('-');
	const baseMonth = toYearMonth(`${yearPart}-${monthPart}`);
	if (closingDay === null) {
		return baseMonth;
	}

	const day = Number(dayPart);
	return day > closingDay ? addMonths(baseMonth, 1) : baseMonth;
}

/**
 * Format a `YearMonth` (`YYYY-MM`) for Brazilian UI display (`MM/YYYY`).
 */
export function formatYearMonth(ym: YearMonth): string {
	const { year, month } = parseYearMonth(ym);
	return `${String(month).padStart(2, '0')}/${String(year).padStart(4, '0')}`;
}

/**
 * Return today's local calendar date in `ym` clamped to the last day of that month.
 */
export function buildIsoDateInMonth(ym: YearMonth, day: number): IsoDate {
	if (!Number.isInteger(day) || day < 1 || day > 31) {
		throw new Error(`Day of month must be an integer between 1 and 31, got ${day}`);
	}
	const { year, month } = parseYearMonth(ym);
	const maxDay = new Date(year, month, 0).getDate();
	const clampedDay = Math.min(day, maxDay);
	return toIsoDate(`${ym}-${String(clampedDay).padStart(2, '0')}`);
}

/**
 * Return today's local calendar year-month formatted as `YYYY-MM`.
 */
export function getCurrentYearMonth(): YearMonth {
	const now = new Date();
	return formatIsoYearMonth(now.getFullYear(), now.getMonth() + 1);
}

/**
 * Extract numeric year and 1-based month from a validated `YearMonth`.
 */
function parseYearMonth(ym: YearMonth): { year: number; month: number } {
	const [yearText, monthText] = ym.split('-');
	return {
		year: Number(yearText),
		month: Number(monthText)
	};
}

/**
 * Format numeric year and 1-based month as a branded `YearMonth`.
 */
function formatIsoYearMonth(year: number, month: number): YearMonth {
	if (year < 0 || year > 9999) {
		throw new Error(`Year out of supported range: ${year}`);
	}
	return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}` as YearMonth;
}
