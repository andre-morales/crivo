import { describe, expect, it } from 'vitest';
import { d, ONE, sum, ZERO } from '#lib/finance/decimal';
import { applyIncomeCaps } from './cap';

describe('applyIncomeCaps', () => {
	it('leaves all members unchanged when nobody breaches their cap', () => {
		const result = applyIncomeCaps([
			{
				memberId: 1,
				sharedBeforeCap: d('650.00'),
				income: d('5000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 2,
				sharedBeforeCap: d('600.00'),
				income: d('3000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			}
		]);

		expect(result.allMembersCapped).toBe(false);
		expect(result.unabsorbedExcess.eq(ZERO)).toBe(true);
		expect(result.members[0].wasCapped).toBe(false);
		expect(result.members[0].sharedAfterCap.toFixed(2)).toBe('650.00');
		expect(result.members[1].sharedAfterCap.toFixed(2)).toBe('600.00');
	});

	it('caps a low-income member and redistributes excess equally among uncapped members', () => {
		const result = applyIncomeCaps([
			{
				memberId: 1,
				sharedBeforeCap: d('650.00'),
				income: d('5000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 2,
				sharedBeforeCap: d('650.00'),
				income: d('5000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 3,
				sharedBeforeCap: d('650.00'),
				income: d('5000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 4,
				sharedBeforeCap: d('600.00'),
				income: d('1200.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			}
		]);

		expect(result.allMembersCapped).toBe(false);
		expect(result.unabsorbedExcess.eq(ZERO)).toBe(true);

		expect(result.members[0].sharedAfterCap.toFixed(2)).toBe('730.00');
		expect(result.members[0].capSurcharge.toFixed(2)).toBe('80.00');
		expect(result.members[1].sharedAfterCap.toFixed(2)).toBe('730.00');
		expect(result.members[2].sharedAfterCap.toFixed(2)).toBe('730.00');

		expect(result.members[3].wasCapped).toBe(true);
		expect(result.members[3].capLimit?.toFixed(2)).toBe('360.00');
		expect(result.members[3].capRelief.toFixed(2)).toBe('240.00');
		expect(result.members[3].sharedAfterCap.toFixed(2)).toBe('360.00');
	});

	it('cascades iteratively when redistributed excess pushes another member over their cap', () => {
		// Member 3 capped at 300 (excess 300 -> +150 each to 1 & 2).
		// Member 2 goes from 600 -> 750, breaching their cap of 700 (excess 50 -> +50 to 1).
		const result = applyIncomeCaps([
			{
				memberId: 1,
				sharedBeforeCap: d('600.00'),
				income: d('5000.00'),
				incomeCapPercent: d('0.50'),
				redistributionWeight: ONE
			},
			{
				memberId: 2,
				sharedBeforeCap: d('600.00'),
				income: d('2000.00'),
				incomeCapPercent: d('0.35'),
				redistributionWeight: ONE
			},
			{
				memberId: 3,
				sharedBeforeCap: d('600.00'),
				income: d('1000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			}
		]);

		expect(result.allMembersCapped).toBe(false);
		expect(result.members[0].sharedAfterCap.toFixed(2)).toBe('800.00');
		expect(result.members[1].wasCapped).toBe(true);
		expect(result.members[1].sharedAfterCap.toFixed(2)).toBe('700.00');
		expect(result.members[2].wasCapped).toBe(true);
		expect(result.members[2].sharedAfterCap.toFixed(2)).toBe('300.00');
		expect(sum(result.members.map((m) => m.sharedAfterCap)).toFixed(2)).toBe('1800.00');
	});

	it('never caps members missing income or cap percentage, and caps zero-income members at R$ 0,00', () => {
		const result = applyIncomeCaps([
			{
				memberId: 1,
				sharedBeforeCap: d('500.00'),
				income: null,
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 2,
				sharedBeforeCap: d('500.00'),
				income: d('2000.00'),
				incomeCapPercent: null,
				redistributionWeight: ONE
			},
			{
				memberId: 3,
				sharedBeforeCap: d('200.00'),
				income: ZERO,
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			}
		]);

		expect(result.members[0].sharedAfterCap.toFixed(2)).toBe('600.00');
		expect(result.members[1].sharedAfterCap.toFixed(2)).toBe('600.00');
		expect(result.members[2].wasCapped).toBe(true);
		expect(result.members[2].sharedAfterCap.toFixed(2)).toBe('0.00');
	});

	it('reports unabsorbed excess when every member hits their protective cap', () => {
		const result = applyIncomeCaps([
			{
				memberId: 1,
				sharedBeforeCap: d('500.00'),
				income: d('1000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			},
			{
				memberId: 2,
				sharedBeforeCap: d('500.00'),
				income: d('1000.00'),
				incomeCapPercent: d('0.30'),
				redistributionWeight: ONE
			}
		]);

		expect(result.allMembersCapped).toBe(true);
		expect(result.unabsorbedExcess.toFixed(2)).toBe('400.00');
		expect(result.members[0].sharedAfterCap.toFixed(2)).toBe('300.00');
		expect(result.members[1].sharedAfterCap.toFixed(2)).toBe('300.00');
	});
});
