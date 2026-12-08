import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d } from '#lib/utils/decimal';
import type { LedgerTransaction } from './transactions';
import { buildLedgerCashFlows, calculateXirr } from './xirr';

describe('calculateXirr', () => {
	it('computes exact annual return over 365 calendar days', () => {
		const rate = calculateXirr([
			{ date: toIsoDate('2025-01-01'), amount: d('-10000') },
			{ date: toIsoDate('2026-01-01'), amount: d('11200') }
		]);

		expect(rate).not.toBeNull();
		expect(rate!.toFixed(6)).toBe('0.120000');
	});

	it('handles leap-year 366-day spans matching Excel XIRR', () => {
		// 2024 is a leap year: 2024-01-01 to 2025-01-01 = 366 days -> (1.12)^(365/366) - 1
		const rate = calculateXirr([
			{ date: toIsoDate('2024-01-01'), amount: d('-10000') },
			{ date: toIsoDate('2025-01-01'), amount: d('11200') }
		]);

		expect(rate).not.toBeNull();
		const expected = d('1.12').pow(d(365).div(366)).minus(1);
		expect(rate!.toFixed(8)).toBe(expected.toFixed(8));
	});

	it('solves multi-cashflow schedules with coupons, amortizations, and final value', () => {
		const flows = [
			{ date: toIsoDate('2024-01-10'), amount: d('-10000') },
			{ date: toIsoDate('2024-07-10'), amount: d('600') },
			{ date: toIsoDate('2025-01-10'), amount: d('2600') },
			{ date: toIsoDate('2025-07-10'), amount: d('-3000') },
			{ date: toIsoDate('2026-01-10'), amount: d('12500') }
		];

		const rate = calculateXirr(flows);
		expect(rate).not.toBeNull();
		expect(rate!.gt('0.10')).toBe(true);
		expect(rate!.lt('0.20')).toBe(true);

		// Verify NPV(rate) ≈ 0 directly
		const npv = flows.reduce((acc, cf) => {
			const days =
				(Date.parse(`${cf.date}T00:00:00Z`) - Date.parse('2024-01-10T00:00:00Z')) / 86_400_000;
			return acc.plus(cf.amount.times(d(1).plus(rate!).pow(d(days).div(365).negated())));
		}, d(0));
		expect(npv.abs().lt('1e-6')).toBe(true);
	});

	it('computes negative returns accurately', () => {
		const rate = calculateXirr([
			{ date: toIsoDate('2025-01-01'), amount: d('-10000') },
			{ date: toIsoDate('2026-01-01'), amount: d('8500') }
		]);

		expect(rate).not.toBeNull();
		expect(rate!.toFixed(6)).toBe('-0.150000');
	});

	it('converges via bisection fallback on extreme returns', () => {
		const steepLoss = calculateXirr([
			{ date: toIsoDate('2025-01-01'), amount: d('-10000') },
			{ date: toIsoDate('2026-01-01'), amount: d('200') } // -98%
		]);
		expect(steepLoss).not.toBeNull();
		expect(steepLoss!.toFixed(4)).toBe('-0.9800');

		const highGain = calculateXirr([
			{ date: toIsoDate('2025-01-01'), amount: d('-1000') },
			{ date: toIsoDate('2025-07-02'), amount: d('5000') } // ~25x annualized
		]);
		expect(highGain).not.toBeNull();
		expect(highGain!.gt('10')).toBe(true);
	});

	it('aggregates multiple cash flows occurring on the same date', () => {
		const rate = calculateXirr([
			{ date: toIsoDate('2025-01-01'), amount: d('-6000') },
			{ date: toIsoDate('2025-01-01'), amount: d('-4000') },
			{ date: toIsoDate('2026-01-01'), amount: d('11000') }
		]);

		expect(rate).not.toBeNull();
		expect(rate!.toFixed(6)).toBe('0.100000');
	});

	it('returns null for degenerate or unbracketed cash flows', () => {
		expect(calculateXirr([])).toBeNull();
		expect(calculateXirr([{ date: toIsoDate('2025-01-01'), amount: d('-1000') }])).toBeNull();
		expect(
			calculateXirr([
				{ date: toIsoDate('2025-01-01'), amount: d('-1000') },
				{ date: toIsoDate('2025-06-01'), amount: d('-500') }
			])
		).toBeNull();
		expect(
			calculateXirr([
				{ date: toIsoDate('2025-01-01'), amount: d('1000') },
				{ date: toIsoDate('2025-06-01'), amount: d('500') }
			])
		).toBeNull();
		expect(
			calculateXirr([
				{ date: toIsoDate('2025-01-01'), amount: d('-1000') },
				{ date: toIsoDate('2025-01-01'), amount: d('1200') }
			])
		).toBeNull();
		expect(
			calculateXirr([
				{ date: toIsoDate('2025-01-01'), amount: d('-1000') },
				{ date: toIsoDate('2025-01-01'), amount: d('1000') },
				{ date: toIsoDate('2026-01-01'), amount: d('500') }
			])
		).toBeNull();
	});
});

describe('buildLedgerCashFlows', () => {
	it('converts ledger events into net investor cash flows up to asOfDate', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-01'),
				quantity: d('10'),
				grossAmount: d('10000'),
				feeAmount: d('50')
			},
			{
				id: 2,
				type: 'COUPON',
				date: toIsoDate('2025-07-01'),
				grossAmount: d('500'),
				taxAmount: d('75')
			},
			{
				id: 3,
				type: 'AMORTIZATION',
				date: toIsoDate('2025-10-01'),
				grossAmount: d('2000'),
				taxAmount: d('0')
			},
			{ id: 4, type: 'SPLIT', date: toIsoDate('2025-11-01'), grossAmount: d('0') },
			{
				id: 5,
				type: 'COUPON',
				date: toIsoDate('2026-06-01'),
				grossAmount: d('600'),
				taxAmount: d('90')
			} // future
		];

		const flows = buildLedgerCashFlows(txs, toIsoDate('2026-01-01'), d('9000'));
		expect(flows).toHaveLength(4);
		expect(flows[0].amount.toFixed()).toBe('-10050');
		expect(flows[1].amount.toFixed()).toBe('425');
		expect(flows[2].amount.toFixed()).toBe('2000');
		expect(flows[3].amount.toFixed()).toBe('9000');

		const xirr = calculateXirr(flows);
		expect(xirr).not.toBeNull();
		expect(xirr!.gt('0.12')).toBe(true);
	});

	it('computes realized XIRR on a closed/matured position without terminal value', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-01'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'MATURITY',
				date: toIsoDate('2026-01-01'),
				grossAmount: d('11500'),
				taxAmount: d('300')
			}
		];

		const flows = buildLedgerCashFlows(txs, toIsoDate('2026-02-01'), d('0'));
		expect(flows).toHaveLength(2);
		const xirr = calculateXirr(flows);
		expect(xirr).not.toBeNull();
		expect(xirr!.toFixed(6)).toBe('0.120000');
	});
});
