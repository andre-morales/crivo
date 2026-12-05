import { afterEach, describe, expect, it, vi } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import {
	addMonths,
	buildIsoDateInMonth,
	formatYearMonth,
	getCurrentYearMonth,
	suggestReferenceMonth,
	toYearMonth
} from './year-month';

describe('year-month utilities', () => {
	afterEach(() => {
		vi.useRealTimers();
	});
	it('validates and trims YYYY-MM strings', () => {
		expect(toYearMonth(' 2026-12 ')).toBe('2026-12');
		expect(toYearMonth('2025-01')).toBe('2025-01');
		expect(() => toYearMonth('2026-00')).toThrow();
		expect(() => toYearMonth('2026-13')).toThrow();
		expect(() => toYearMonth('2026-1')).toThrow();
		expect(() => toYearMonth('2026-12-01')).toThrow();
	});

	it('shifts months cleanly across year boundaries forward and backward', () => {
		const dec = toYearMonth('2026-12');
		expect(addMonths(dec, 0)).toBe('2026-12');
		expect(addMonths(dec, 1)).toBe('2027-01');
		expect(addMonths(dec, 14)).toBe('2028-02');
		expect(addMonths(toYearMonth('2026-01'), -1)).toBe('2025-12');
		expect(addMonths(toYearMonth('2026-03'), -15)).toBe('2024-12');
	});

	it('suggests current or next reference month based on card closing day', () => {
		expect(suggestReferenceMonth(toIsoDate('2026-12-10'), null)).toBe('2026-12');
		expect(suggestReferenceMonth(toIsoDate('2026-12-10'), 10)).toBe('2026-12');
		expect(suggestReferenceMonth(toIsoDate('2026-12-11'), 10)).toBe('2027-01');
		expect(suggestReferenceMonth(toIsoDate('2026-05-05'), 25)).toBe('2026-05');
	});

	it('formats YYYY-MM as MM/YYYY', () => {
		expect(formatYearMonth(toYearMonth('2026-04'))).toBe('04/2026');
		expect(formatYearMonth(toYearMonth('2026-12'))).toBe('12/2026');
	});

	it('returns the current local calendar year-month', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 2, 15, 12, 0, 0));
		expect(getCurrentYearMonth()).toBe('2026-03');
	});

	it('builds clamped ISO dates within a target month', () => {
		expect(buildIsoDateInMonth(toYearMonth('2026-05'), 15)).toBe('2026-05-15');
		expect(buildIsoDateInMonth(toYearMonth('2026-02'), 31)).toBe('2026-02-28');
		expect(buildIsoDateInMonth(toYearMonth('2024-02'), 31)).toBe('2024-02-29');
		expect(buildIsoDateInMonth(toYearMonth('2026-04'), 31)).toBe('2026-04-30');
		expect(() => buildIsoDateInMonth(toYearMonth('2026-05'), 0)).toThrow();
		expect(() => buildIsoDateInMonth(toYearMonth('2026-05'), 32)).toThrow();
	});
});
