import { describe, expect, it } from 'vitest';
import { d, sum, ZERO } from '#lib/finance/decimal';
import { allocateByWeights } from './split';

describe('allocateByWeights', () => {
	it('splits R$ 100,00 equally across 3 participants with cent-exact Largest Remainder', () => {
		const result = allocateByWeights(d('100.00'), [
			{ memberId: 1, weight: d('1') },
			{ memberId: 2, weight: d('1') },
			{ memberId: 3, weight: d('1') }
		]);

		expect(result.get(1)?.toFixed(2)).toBe('33.34');
		expect(result.get(2)?.toFixed(2)).toBe('33.33');
		expect(result.get(3)?.toFixed(2)).toBe('33.33');
		expect(sum(result.values()).eq(d('100.00'))).toBe(true);
	});

	it('splits evenly across 4 participants without rounding drift', () => {
		const result = allocateByWeights(d('200.00'), [
			{ memberId: 10, weight: d('1') },
			{ memberId: 20, weight: d('1') },
			{ memberId: 30, weight: d('1') },
			{ memberId: 40, weight: d('1') }
		]);

		for (const memberId of [10, 20, 30, 40]) {
			expect(result.get(memberId)?.toFixed(2)).toBe('50.00');
		}
	});

	it('splits proportionally using custom weights', () => {
		const result = allocateByWeights(d('100.00'), [
			{ memberId: 1, weight: d('2') },
			{ memberId: 2, weight: d('1') },
			{ memberId: 3, weight: d('1') }
		]);

		expect(result.get(1)?.toFixed(2)).toBe('50.00');
		expect(result.get(2)?.toFixed(2)).toBe('25.00');
		expect(result.get(3)?.toFixed(2)).toBe('25.00');
	});

	it('handles zero and sub-penny per-member amounts deterministically', () => {
		const zeroResult = allocateByWeights(ZERO, [
			{ memberId: 1, weight: d('1') },
			{ memberId: 2, weight: d('1') }
		]);
		expect(zeroResult.get(1)?.eq(ZERO)).toBe(true);
		expect(zeroResult.get(2)?.eq(ZERO)).toBe(true);

		const twoCents = allocateByWeights(d('0.02'), [
			{ memberId: 4, weight: d('1') },
			{ memberId: 2, weight: d('1') },
			{ memberId: 1, weight: d('1') },
			{ memberId: 3, weight: d('1') }
		]);
		expect(twoCents.get(1)?.toFixed(2)).toBe('0.01');
		expect(twoCents.get(2)?.toFixed(2)).toBe('0.01');
		expect(twoCents.get(3)?.toFixed(2)).toBe('0.00');
		expect(twoCents.get(4)?.toFixed(2)).toBe('0.00');
	});

	it('rejects empty, duplicate, non-positive-weight, or negative-amount inputs', () => {
		expect(() => allocateByWeights(d('-1'), [{ memberId: 1, weight: d('1') }])).toThrow();
		expect(() => allocateByWeights(d('10'), [])).toThrow();
		expect(() =>
			allocateByWeights(d('10'), [
				{ memberId: 1, weight: d('1') },
				{ memberId: 1, weight: d('2') }
			])
		).toThrow();
		expect(() => allocateByWeights(d('10'), [{ memberId: 1, weight: ZERO }])).toThrow();
	});
});
