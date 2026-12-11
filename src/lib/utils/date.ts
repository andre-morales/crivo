declare const isoDateBrand: unique symbol;
export type IsoDate = string & {
	readonly [isoDateBrand]: true;
};

export interface DateParts {
	year: number;
	month: number; // 1..12
	day: number; // 1..31
}

export function toIsoDate(iso: string): IsoDate {
	const { year, month, day } = parseIsoDate(iso);
	return formatIsoDate(year, month, day);
}

/**
 * Type guard checking whether a string is a valid calendar ISO date (YYYY-MM-DD).
 */
export function isIsoDate(iso: string): iso is IsoDate {
	try {
		parseIsoDate(iso);
		return true;
	} catch {
		return false;
	}
}

/**
 * Return today's local calendar date formatted as YYYY-MM-DD.
 */
export function getTodayIsoDate(): IsoDate {
	const now = new Date();
	return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * Convert ISO YYYY-MM-DD to Brazilian DD/MM/YYYY format.
 */
export function isoToBrDate(iso: IsoDate): string {
	const { year, month, day } = parseIsoDate(iso);
	return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${String(year).padStart(4, '0')}`;
}

/**
 * Convert Brazilian DD/MM/YYYY to validated ISO YYYY-MM-DD format.
 */
export function brDateToIso(br: string): IsoDate {
	const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br.trim());
	if (!match) {
		throw new Error(`Invalid BR date format: "${br}" (expected DD/MM/YYYY)`);
	}

	return toIsoDate(`${match[3]}-${match[2]}-${match[1]}`);
}

/**
 * Add calendar days to an ISO date string (YYYY-MM-DD).
 */
export function addCalendarDays(iso: IsoDate, days: number): IsoDate {
	const dt = isoToUtcDate(iso);
	dt.setUTCDate(dt.getUTCDate() + days);
	return utcDateToIso(dt);
}

/**
 * Count signed calendar days between two ISO date strings (endIso - startIso).
 */
export function calendarDaysBetween(startIso: IsoDate, endIso: IsoDate): number {
	const msPerDay = 86_400_000;
	return Math.round((isoToUtcDate(endIso).getTime() - isoToUtcDate(startIso).getTime()) / msPerDay);
}

/**
 * Shift (year, month) by a signed month delta and return normalized { year, month }.
 */
export function addMonths(
	year: number,
	month: number,
	deltaMonths: number
): { year: number; month: number } {
	const totalMonths = year * 12 + (month - 1) + deltaMonths;
	return {
		year: Math.floor(totalMonths / 12),
		month: (((totalMonths % 12) + 12) % 12) + 1
	};
}

/**
 * Convert an ISO date string (YYYY-MM-DD) to a UTC Date object at midnight.
 */
export function isoToUtcDate(iso: IsoDate): Date {
	const { year, month, day } = parseIsoDate(iso);
	return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Convert a UTC Date object to YYYY-MM-DD.
 */
export function utcDateToIso(date: Date): IsoDate {
	return formatIsoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/**
 * Parse an ISO date string (YYYY-MM-DD) into validated numeric parts.
 */
export function parseIsoDate(iso: string): DateParts {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) {
		throw new Error(`Invalid ISO date string: "${iso}" (expected YYYY-MM-DD)`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const check = new Date(Date.UTC(year, month - 1, day));
	if (
		check.getUTCFullYear() !== year ||
		check.getUTCMonth() !== month - 1 ||
		check.getUTCDate() !== day
	) {
		throw new Error(`Invalid calendar date: "${iso}"`);
	}
	return { year, month, day };
}

/**
 * Format numeric year, month (1..12), day (1..31) as YYYY-MM-DD.
 */
export function formatIsoDate(year: number, month: number, day: number): IsoDate {
	const str = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	return str as IsoDate;
}
