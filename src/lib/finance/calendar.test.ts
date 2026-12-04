import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { businessDaysInMonth, countBusinessDays, listBusinessDays } from './calendar';

describe('ANBIMA 252 business-day calendar', () => {
	it('excludes movable ANBIMA holidays derived from Easter across years', () => {
		// 2024: Easter Mar 31 -> Good Friday Mar 29 excluded
		expect(listBusinessDays(toIsoDate('2024-03-28'), toIsoDate('2024-04-01'))).toEqual([
			'2024-04-01'
		]);

		// 2025: Easter Apr 20 -> Carnaval Mon Mar 3 & Tue Mar 4 excluded; Ash Wednesday Mar 5 is a business day
		expect(listBusinessDays(toIsoDate('2025-02-28'), toIsoDate('2025-03-05'))).toEqual([
			'2025-03-05'
		]);
		// 2025 Good Friday Apr 18 & Tiradentes Apr 21 excluded
		expect(listBusinessDays(toIsoDate('2025-04-17'), toIsoDate('2025-04-22'))).toEqual([
			'2025-04-22'
		]);
		// 2025 Corpus Christi Jun 19 excluded
		expect(listBusinessDays(toIsoDate('2025-06-18'), toIsoDate('2025-06-20'))).toEqual([
			'2025-06-20'
		]);

		// 2026: Easter Apr 5 -> Good Friday Apr 3 excluded
		expect(listBusinessDays(toIsoDate('2026-04-02'), toIsoDate('2026-04-06'))).toEqual([
			'2026-04-06'
		]);
	});

	it('handles Consciência Negra (Nov 20) starting from 2024 only', () => {
		expect(listBusinessDays(toIsoDate('2023-11-19'), toIsoDate('2023-11-20'))).toEqual([
			'2023-11-20'
		]);
		expect(listBusinessDays(toIsoDate('2024-11-19'), toIsoDate('2024-11-20'))).toEqual([]);
		expect(listBusinessDays(toIsoDate('2025-11-19'), toIsoDate('2025-11-20'))).toEqual([]);
	});

	it('distinguishes weekdays, weekends, and fixed holidays', () => {
		// Excludes Jan 1 (New Year) and Jan 4-5 (weekend)
		expect(listBusinessDays(toIsoDate('2024-12-31'), toIsoDate('2025-01-06'))).toEqual([
			'2025-01-02',
			'2025-01-03',
			'2025-01-06'
		]);
	});

	it('counts and lists business days in (start, end]', () => {
		expect(countBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2025-01-02'))).toBe(0);
		expect(countBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2025-01-01'))).toBe(0);
		// Thu Jan 2 -> Mon Jan 6: Fri Jan 3 + Mon Jan 6 = 2 business days
		expect(listBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2025-01-06'))).toEqual([
			'2025-01-03',
			'2025-01-06'
		]);
		expect(countBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2025-01-06'))).toBe(2);
		// Full year 2025 has 252 ANBIMA business days
		expect(countBusinessDays(toIsoDate('2024-12-31'), toIsoDate('2025-12-31'))).toBe(252);
	});

	it('counts business days in a calendar month', () => {
		// Jan 2025: 23 weekdays minus Jan 1 = 22 business days
		expect(businessDaysInMonth(2025, 1)).toBe(22);
	});
});
