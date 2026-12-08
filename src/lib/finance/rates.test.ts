import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d } from '#lib/utils/decimal';
import { annualToDailyRate, annualToMonthlyRate, RateSeries } from './rates';

describe('RateSeries', () => {
	it('handles empty or omitted input maps', () => {
		const empty = new RateSeries();
		expect(empty.earliestDate).toBeNull();
		expect(empty.latestDate).toBeNull();
		expect(empty.get(toIsoDate('2025-01-02'))).toBeUndefined();
		expect(empty.latestOnOrBefore('2025-01-02')).toBeNull();
	});

	it('supports exact lookups and binary-search latestOnOrBefore across unsorted entries', () => {
		const series = new RateSeries(
			new Map([
				[toIsoDate('2025-01-10'), d('0.0005')],
				[toIsoDate('2025-01-02'), d('0.0004')],
				[toIsoDate('2025-01-06'), d('0.00045')]
			])
		);

		expect(series.earliestDate).toBe('2025-01-02');
		expect(series.latestDate).toBe('2025-01-10');
		expect(series.get(toIsoDate('2025-01-06'))?.toFixed()).toBe('0.00045');
		expect(series.get(toIsoDate('2025-01-07'))).toBeUndefined();

		expect(series.latestOnOrBefore('2025-01-01')).toBeNull();
		expect(series.latestOnOrBefore('2025-01-02')?.toFixed()).toBe('0.0004');
		expect(series.latestOnOrBefore('2025-01-08')?.toFixed()).toBe('0.00045');
		expect(series.latestOnOrBefore('2025-02-01')?.toFixed()).toBe('0.0005');
	});
});

describe('rate conversions', () => {
	it('converts annual rates to ANBIMA 252-day daily and 12-month monthly equivalents', () => {
		const daily = annualToDailyRate(d('0.12'));
		expect(d(1).plus(daily).pow(252).toFixed(10)).toBe('1.1200000000');

		const monthly = annualToMonthlyRate(d('0.06'));
		expect(d(1).plus(monthly).pow(12).toFixed(10)).toBe('1.0600000000');
	});
});
