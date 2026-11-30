import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import type { LedgerTransaction } from './core';
import { replayWeightedAverageLedger, sampleWeightedAverageStates } from './weighted-average';

describe('replayWeightedAverageLedger', () => {
	it('computes Preço Médio Ponderado across multiple buys and partial sell', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: '100',
				grossAmount: '10000',
				feeAmount: '10'
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2025-02-03'),
				quantity: '100',
				grossAmount: '11990',
				feeAmount: '0'
			},
			// Total: 200 units, costBasis = 22000 -> avgCost = 110
			{
				id: 3,
				type: 'SELL',
				date: toIsoDate('2025-03-03'),
				quantity: '50',
				grossAmount: '6500',
				feeAmount: '5'
			}
		];

		const res = replayWeightedAverageLedger(txs);
		expect(res.openQuantity.toFixed()).toBe('150');
		expect(res.remainingCostBasis.toFixed()).toBe('16500');
		expect(res.averageCost.toFixed()).toBe('110');
		expect(res.totalInvested.toFixed()).toBe('22000');
		// Realized gain: 6500 - 5 - (50 * 110 = 5500) = 995
		expect(res.realizedGainGross.toFixed()).toBe('995');
	});

	it('handles FII AMORTIZATION, DIVIDEND, JCP, and SPLIT (desdobramento & grupamento)', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: toIsoDate('2025-01-02'), quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'DIVIDEND', date: toIsoDate('2025-02-15'), grossAmount: '12' },
			{ id: 3, type: 'JCP', date: toIsoDate('2025-03-15'), grossAmount: '20', taxAmount: '3' },
			{ id: 4, type: 'AMORTIZATION', date: toIsoDate('2025-04-01'), grossAmount: '200' },
			// 10:1 split: 10 units @ cost 800 (avg 80) -> 100 units @ cost 800 (avg 8)
			{ id: 5, type: 'SPLIT', date: toIsoDate('2025-05-01'), grossAmount: '0', splitRatio: '10' },
			// 1:5 grupamento: 100 units -> 20 units @ cost 800 (avg 40)
			{ id: 6, type: 'SPLIT', date: toIsoDate('2025-06-01'), grossAmount: '0', splitRatio: '0.2' }
		];

		const res = replayWeightedAverageLedger(txs);
		expect(res.openQuantity.toFixed()).toBe('20');
		expect(res.remainingCostBasis.toFixed()).toBe('800');
		expect(res.averageCost.toFixed()).toBe('40');
		expect(res.totalDividendsNet.toFixed()).toBe('12');
		expect(res.totalJcpNet.toFixed()).toBe('17');
		expect(res.totalAmortizationsNet.toFixed()).toBe('200');
		expect(res.totalCashReceivedNet.toFixed()).toBe('229');
	});

	it('rejects oversells and filters by asOfDate', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: toIsoDate('2025-01-02'), quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'SELL', date: toIsoDate('2025-06-01'), quantity: '12', grossAmount: '1500' }
		];

		expect(replayWeightedAverageLedger(txs, toIsoDate('2025-03-01')).openQuantity.toFixed()).toBe(
			'10'
		);
		expect(() => replayWeightedAverageLedger(txs)).toThrow(/Insufficient open quantity/);
	});
});

describe('sampleWeightedAverageStates', () => {
	it('returns an empty array when dates is empty', () => {
		const res = sampleWeightedAverageStates(
			[{ id: 1, type: 'BUY', date: toIsoDate('2025-01-02'), quantity: '10', grossAmount: '1000' }],
			[]
		);
		expect(res).toEqual([]);
	});

	it('tracks quantity, cost basis, average cost, and firstBuyDate across dates', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: toIsoDate('2025-01-10'), quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'SPLIT', date: toIsoDate('2025-02-01'), grossAmount: '0', splitRatio: '2' },
			{ id: 3, type: 'AMORTIZATION', date: toIsoDate('2025-03-01'), grossAmount: '200' },
			{ id: 4, type: 'SELL', date: toIsoDate('2025-04-01'), quantity: '5', grossAmount: '300' }
		];

		const samples = sampleWeightedAverageStates(txs, [
			toIsoDate('2025-01-05'),
			toIsoDate('2025-01-10'),
			toIsoDate('2025-02-01'),
			toIsoDate('2025-03-01'),
			toIsoDate('2025-04-01')
		]);

		expect(samples[0].firstBuyDate).toBeNull();
		expect(samples[0].openQuantity.toFixed()).toBe('0');

		expect(samples[1].firstBuyDate).toBe('2025-01-10');
		expect(samples[1].openQuantity.toFixed()).toBe('10');
		expect(samples[1].averageCost.toFixed()).toBe('100');

		expect(samples[2].openQuantity.toFixed()).toBe('20');
		expect(samples[2].averageCost.toFixed()).toBe('50');

		expect(samples[3].remainingCostBasis.toFixed()).toBe('800');
		expect(samples[3].averageCost.toFixed()).toBe('40');

		expect(samples[4].firstBuyDate).toBe('2025-01-10');
		expect(samples[4].openQuantity.toFixed()).toBe('15');
		expect(samples[4].remainingCostBasis.toFixed()).toBe('600');
		expect(samples[4].averageCost.toFixed()).toBe('40');
	});
});
