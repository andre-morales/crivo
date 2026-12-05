import { describe, expect, it } from 'vitest';
import { d, sum, ZERO } from '#lib/finance/decimal';
import { generateInstallmentSchedule } from './installments';
import { toYearMonth } from './year-month';

describe('generateInstallmentSchedule', () => {
	it('splits R$ 100,00 into 3 cent-exact installments across year boundaries', () => {
		const slices = generateInstallmentSchedule(d('100.00'), 3, toYearMonth('2026-11'));

		expect(
			slices.map((s) => ({
				n: s.installmentNumber,
				total: s.installmentTotal,
				month: s.referenceMonth,
				amount: s.amount.toFixed(2)
			}))
		).toEqual([
			{ n: 1, total: 3, month: '2026-11', amount: '33.34' },
			{ n: 2, total: 3, month: '2026-12', amount: '33.33' },
			{ n: 3, total: 3, month: '2027-01', amount: '33.33' }
		]);
		expect(sum(slices.map((s) => s.amount)).eq(d('100.00'))).toBe(true);
	});

	it('handles single-installment purchases', () => {
		const slices = generateInstallmentSchedule(d('250.50'), 1, toYearMonth('2026-08'));
		expect(slices).toHaveLength(1);
		expect(slices[0].amount.toFixed(2)).toBe('250.50');
		expect(slices[0].referenceMonth).toBe('2026-08');
	});

	it('rejects invalid installment counts or non-positive amounts', () => {
		expect(() => generateInstallmentSchedule(d('100'), 0, toYearMonth('2026-01'))).toThrow();
		expect(() => generateInstallmentSchedule(d('100'), 1.5, toYearMonth('2026-01'))).toThrow();
		expect(() => generateInstallmentSchedule(ZERO, 2, toYearMonth('2026-01'))).toThrow();
		expect(() => generateInstallmentSchedule(d('-50'), 2, toYearMonth('2026-01'))).toThrow();
	});
});
