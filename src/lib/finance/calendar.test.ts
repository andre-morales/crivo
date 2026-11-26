import { describe, expect, it } from 'vitest';
import {
	addCalendarDays,
	businessDaysInMonth,
	calendarDaysBetween,
	computeEasterSunday,
	countBusinessDays,
	isBusinessDay,
	isNationalHoliday,
	listBusinessDays
} from './calendar';

describe('ANBIMA 252 business-day calendar', () => {
	it('computes Easter Sunday accurately across years', () => {
		expect(computeEasterSunday(2024)).toBe('2024-03-31');
		expect(computeEasterSunday(2025)).toBe('2025-04-20');
		expect(computeEasterSunday(2026)).toBe('2026-04-05');
	});

	it('identifies movable ANBIMA holidays (Carnaval, Good Friday, Corpus Christi)', () => {
		// 2025: Easter is Apr 20 -> Carnaval Mon Mar 3, Tue Mar 4; Good Friday Apr 18; Corpus Christi Jun 19
		expect(isNationalHoliday('2025-03-03')).toBe(true);
		expect(isNationalHoliday('2025-03-04')).toBe(true);
		expect(isNationalHoliday('2025-03-05')).toBe(false); // Ash Wednesday is a business day for ANBIMA
		expect(isNationalHoliday('2025-04-18')).toBe(true);
		expect(isNationalHoliday('2025-06-19')).toBe(true);
	});

	it('handles Consciência Negra (Nov 20) starting from 2024 only', () => {
		expect(isNationalHoliday('2023-11-20')).toBe(false);
		expect(isBusinessDay('2023-11-20')).toBe(true);
		expect(isNationalHoliday('2024-11-20')).toBe(true);
		expect(isBusinessDay('2024-11-20')).toBe(false);
		expect(isNationalHoliday('2025-11-20')).toBe(true);
	});

	it('distinguishes weekdays, weekends, and holidays', () => {
		expect(isBusinessDay('2025-01-01')).toBe(false); // New Year
		expect(isBusinessDay('2025-01-02')).toBe(true); // Thursday
		expect(isBusinessDay('2025-01-04')).toBe(false); // Saturday
		expect(isBusinessDay('2025-01-05')).toBe(false); // Sunday
	});

	it('counts and lists business days in (start, end]', () => {
		expect(countBusinessDays('2025-01-02', '2025-01-02')).toBe(0);
		expect(countBusinessDays('2025-01-02', '2025-01-01')).toBe(0);
		// Thu Jan 2 -> Mon Jan 6: Fri Jan 3 + Mon Jan 6 = 2 business days
		expect(listBusinessDays('2025-01-02', '2025-01-06')).toEqual(['2025-01-03', '2025-01-06']);
		expect(countBusinessDays('2025-01-02', '2025-01-06')).toBe(2);
		// Full year 2025 has 252 ANBIMA business days
		expect(countBusinessDays('2024-12-31', '2025-12-31')).toBe(252);
	});

	it('counts business days in a month and calendar days between dates', () => {
		// Jan 2025: 23 weekdays minus Jan 1 = 22 business days
		expect(businessDaysInMonth(2025, 1)).toBe(22);
		expect(calendarDaysBetween('2025-01-01', '2025-07-01')).toBe(181);
		expect(addCalendarDays('2025-01-31', 1)).toBe('2025-02-01');
	});
});
