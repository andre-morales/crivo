import {
	addCalendarDays,
	formatIsoDate,
	type IsoDate,
	isoToUtcDate,
	parseIsoDate,
	utcDateToIso
} from '#lib/utils/date';

const holidayCache = new Map<number, Set<string>>();

/**
 * List all ANBIMA business days strictly after startIso up to and including endIso: (startIso, endIso].
 * Returns an empty array if endIso <= startIso.
 */
export function listBusinessDays(startIso: IsoDate, endIso: IsoDate): IsoDate[] {
	const start = isoToUtcDate(startIso);
	const end = isoToUtcDate(endIso);
	if (end.getTime() <= start.getTime()) return [];

	const result: IsoDate[] = [];
	const cursor = new Date(start.getTime());
	cursor.setUTCDate(cursor.getUTCDate() + 1);

	while (cursor.getTime() <= end.getTime()) {
		const iso = utcDateToIso(cursor);
		const dow = cursor.getUTCDay();
		if (dow !== 0 && dow !== 6 && !isNationalHoliday(iso)) {
			result.push(iso);
		}
		cursor.setUTCDate(cursor.getUTCDate() + 1);
	}

	return result;
}

/**
 * Count ANBIMA business days in (startIso, endIso].
 * Standard Brazilian Renda Fixa convention: same day = 0, Monday -> Tuesday = 1.
 */
export function countBusinessDays(startIso: IsoDate, endIso: IsoDate): number {
	return listBusinessDays(startIso, endIso).length;
}

/**
 * Count total ANBIMA business days in a given calendar month (month is 1..12).
 */
export function businessDaysInMonth(year: number, month: number): number {
	if (month < 1 || month > 12) {
		throw new Error(`Invalid month: ${month} (expected 1..12)`);
	}
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	let count = 0;
	for (let day = 1; day <= lastDay; day++) {
		if (isBusinessDay(formatIsoDate(year, month, day))) {
			count++;
		}
	}
	return count;
}

/**
 * Returns true if the ISO date is a Brazilian business day (weekday and not an ANBIMA holiday).
 */
function isBusinessDay(iso: IsoDate): boolean {
	const dt = isoToUtcDate(iso);
	const dow = dt.getUTCDay();
	if (dow === 0 || dow === 6) return false;
	return !isNationalHoliday(iso);
}

/**
 * Returns true if the ISO date is an ANBIMA national holiday.
 */
function isNationalHoliday(iso: IsoDate): boolean {
	const { year } = parseIsoDate(iso);
	return getNationalHolidays(year).has(iso);
}

/**
 * Return the set of ANBIMA Brazilian national holidays (YYYY-MM-DD) for a given year.
 */
function getNationalHolidays(year: number): Set<string> {
	const cached = holidayCache.get(year);
	if (cached) return cached;

	const easter = computeEasterSunday(year);
	const holidays = new Set<string>([
		// Fixed national holidays
		formatIsoDate(year, 1, 1), // Confraternização Universal
		formatIsoDate(year, 4, 21), // Tiradentes
		formatIsoDate(year, 5, 1), // Dia do Trabalho
		formatIsoDate(year, 9, 7), // Independência do Brasil
		formatIsoDate(year, 10, 12), // Nossa Senhora Aparecida
		formatIsoDate(year, 11, 2), // Finados
		formatIsoDate(year, 11, 15), // Proclamação da República
		formatIsoDate(year, 12, 25), // Natal
		// Movable ANBIMA holidays derived from Easter
		addCalendarDays(easter, -48), // Segunda-feira de Carnaval
		addCalendarDays(easter, -47), // Terça-feira de Carnaval
		addCalendarDays(easter, -2), // Sexta-feira Santa
		addCalendarDays(easter, 60) // Corpus Christi
	]);

	// Dia Nacional de Zumbi e da Consciência Negra became a national holiday in 2024 (Lei 14.759/2023)
	if (year >= 2024) {
		holidays.add(formatIsoDate(year, 11, 20));
	}

	holidayCache.set(year, holidays);
	return holidays;
}

/**
 * Compute Easter Sunday (YYYY-MM-DD) for any Gregorian year using the
 * Anonymous Gregorian algorithm (Meeus / Jones / Butcher, Nature 1876).
 *
 * Used to derive Brazil's movable ANBIMA holidays (Carnaval, Good Friday,
 * and Corpus Christi) without maintaining a hardcoded holiday table that expires.
 */
function computeEasterSunday(year: number): IsoDate {
	// Position in the 19-year Metonic lunar cycle (golden number - 1)
	const a = year % 19;
	// Century and year-within-century
	const b = Math.floor(year / 100);
	const c = year % 100;
	// Gregorian century leap-year correction
	const d = Math.floor(b / 4);
	const e = b % 4;
	// Proemptosis (lunar orbit correction across centuries)
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	// Days from March 21 to the Paschal full moon (epact)
	const h = (19 * a + b - d - g + 15) % 30;
	// Leap years within the century
	const i = Math.floor(c / 4);
	const k = c % 4;
	// Days from the Paschal full moon to the following Sunday
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	// Correction for the rare edge case where Easter would fall on April 26
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	// Final month (3 = March, 4 = April) and day
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return formatIsoDate(year, month, day);
}
