import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { WeightedAverageCursor } from './weighted-average-cursor';

describe('WeightedAverageCursor', () => {
	it('tracks quantity, cost basis, average cost, and firstBuyDate across dates', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-10'),
				quantity: d('10'),
				grossAmount: d('1000')
			},
			{
				id: 2,
				type: 'SPLIT',
				date: toIsoDate('2025-02-01'),
				grossAmount: ZERO,
				splitRatio: d('2')
			},
			{ id: 3, type: 'AMORTIZATION', date: toIsoDate('2025-03-01'), grossAmount: d('200') },
			{
				id: 4,
				type: 'SELL',
				date: toIsoDate('2025-04-01'),
				quantity: d('5'),
				grossAmount: d('300')
			}
		];

		const cursor = new WeightedAverageCursor(txs, toIsoDate('2025-04-01'));
		const beforeBuy = cursor.sampleAt(toIsoDate('2025-01-05'));
		const afterBuy = cursor.sampleAt(toIsoDate('2025-01-10'));
		const afterSplit = cursor.sampleAt(toIsoDate('2025-02-01'));
		const afterAmort = cursor.sampleAt(toIsoDate('2025-03-01'));
		const afterSell = cursor.sampleAt(toIsoDate('2025-04-01'));

		expect(beforeBuy.firstBuyDate).toBeNull();
		expect(beforeBuy.openQuantity.toFixed()).toBe('0');

		expect(afterBuy.firstBuyDate).toBe('2025-01-10');
		expect(afterBuy.openQuantity.toFixed()).toBe('10');
		expect(afterBuy.averageCost.toFixed()).toBe('100');

		expect(afterSplit.openQuantity.toFixed()).toBe('20');
		expect(afterSplit.averageCost.toFixed()).toBe('50');

		expect(afterAmort.remainingCostBasis.toFixed()).toBe('800');
		expect(afterAmort.averageCost.toFixed()).toBe('40');

		expect(afterSell.firstBuyDate).toBe('2025-01-10');
		expect(afterSell.openQuantity.toFixed()).toBe('15');
		expect(afterSell.remainingCostBasis.toFixed()).toBe('600');
		expect(afterSell.averageCost.toFixed()).toBe('40');
	});

	it('ignores transactions after maxDate', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-10'),
				quantity: d('10'),
				grossAmount: d('1000')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2025-02-10'),
				quantity: d('10'),
				grossAmount: d('1200')
			}
		];

		const cursor = new WeightedAverageCursor(txs, toIsoDate('2025-01-31'));
		expect(cursor.sampleAt(toIsoDate('2025-02-15')).openQuantity.toFixed()).toBe('10');
	});
});
