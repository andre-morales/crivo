import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { replayWeightedAverageLedger } from './weighted-average';

describe('replayWeightedAverageLedger', () => {
	it('computes Preço Médio Ponderado across multiple buys and partial sell', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('100'),
				grossAmount: d('10000'),
				feeAmount: d('10')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2025-02-03'),
				quantity: d('100'),
				grossAmount: d('11990'),
				feeAmount: ZERO
			},
			// Total: 200 units, costBasis = 22000 -> avgCost = 110
			{
				id: 3,
				type: 'SELL',
				date: toIsoDate('2025-03-03'),
				quantity: d('50'),
				grossAmount: d('6500'),
				feeAmount: d('5')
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
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('1000')
			},
			{ id: 2, type: 'DIVIDEND', date: toIsoDate('2025-02-15'), grossAmount: d('12') },
			{
				id: 3,
				type: 'JCP',
				date: toIsoDate('2025-03-15'),
				grossAmount: d('20'),
				taxAmount: d('3')
			},
			{ id: 4, type: 'AMORTIZATION', date: toIsoDate('2025-04-01'), grossAmount: d('200') },
			// 10:1 split: 10 units @ cost 800 (avg 80) -> 100 units @ cost 800 (avg 8)
			{
				id: 5,
				type: 'SPLIT',
				date: toIsoDate('2025-05-01'),
				grossAmount: ZERO,
				splitRatio: d('10')
			},
			// 1:5 grupamento: 100 units -> 20 units @ cost 800 (avg 40)
			{
				id: 6,
				type: 'SPLIT',
				date: toIsoDate('2025-06-01'),
				grossAmount: ZERO,
				splitRatio: d('0.2')
			}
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
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('1000')
			},
			{
				id: 2,
				type: 'SELL',
				date: toIsoDate('2025-06-01'),
				quantity: d('12'),
				grossAmount: d('1500')
			}
		];

		expect(replayWeightedAverageLedger(txs, toIsoDate('2025-03-01')).openQuantity.toFixed()).toBe(
			'10'
		);
		expect(() => replayWeightedAverageLedger(txs)).toThrow(/Insufficient open quantity/);
	});
});
