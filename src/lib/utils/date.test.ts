import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	addCalendarDays,
	addMonths,
	brDateToIso,
	calendarDaysBetween,
	formatIsoDate,
	getTodayIsoDate,
	isIsoDate,
	isoToBrDate,
	isoToUtcDate,
	parseIsoDate,
	toIsoDate,
	utcDateToIso
} from './date';

describe('ISO & Brazilian date utilities', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('parses and formats valid ISO dates and rejects invalid ones', () => {
		expect(parseIsoDate('2025-02-28')).toEqual({ year: 2025, month: 2, day: 28 });
		expect(formatIsoDate(2025, 2, 5)).toBe('2025-02-05');
		expect(() => parseIsoDate('2025-02-30')).toThrow(/Invalid calendar date/);
		expect(() => parseIsoDate('28/02/2025')).toThrow(/Invalid ISO date/);
		expect(isIsoDate('2025-02-28')).toBe(true);
		expect(isIsoDate('2025-02-30')).toBe(false);
		expect(isIsoDate('28/02/2025')).toBe(false);
	});

	it('converts between ISO YYYY-MM-DD and Brazilian DD/MM/YYYY with validation', () => {
		expect(isoToBrDate(toIsoDate('2025-03-07'))).toBe('07/03/2025');
		expect(brDateToIso('07/03/2025')).toBe('2025-03-07');
		expect(() => brDateToIso('31/02/2025')).toThrow(/Invalid calendar date/);
		expect(() => brDateToIso('2025-03-07')).toThrow(/Invalid BR date format/);
	});

	it('converts between ISO strings and UTC Date objects', () => {
		const dt = isoToUtcDate(toIsoDate('2025-07-09'));
		expect(utcDateToIso(dt)).toBe('2025-07-09');
	});

	it('adds calendar days and shifts months across year boundaries', () => {
		expect(addCalendarDays(toIsoDate('2025-01-31'), 1)).toBe('2025-02-01');
		expect(addCalendarDays(toIsoDate('2024-02-28'), 1)).toBe('2024-02-29');
		expect(addMonths(2025, 1, -1)).toEqual({ year: 2024, month: 12 });
		expect(addMonths(2025, 12, 2)).toEqual({ year: 2026, month: 2 });
		expect(calendarDaysBetween(toIsoDate('2025-01-01'), toIsoDate('2025-07-01'))).toBe(181);
		expect(calendarDaysBetween(toIsoDate('2024-02-28'), toIsoDate('2024-03-01'))).toBe(2);
	});

	it('returns local today date as YYYY-MM-DD', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 10, 26, 10, 15, 0));
		expect(getTodayIsoDate()).toBe('2026-11-26');
	});
});
