import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, roundMoney, ZERO } from '../decimal';
import type { LedgerTransaction } from './core';
import { replayLotFifoLedger, sampleLotFifoOpenLots } from './lot-fifo';

describe('replayLotFifoLedger', () => {
	it('opens a single lot on BUY and includes fees in cost basis', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-10'),
				quantity: d('10'),
				unitPrice: d('1000'),
				grossAmount: d('10000'),
				feeAmount: d('25'),
				contractedRate: d('0.075')
			}
		];

		const res = replayLotFifoLedger(txs);

		expect(res.openLots).toHaveLength(1);
		expect(res.openLots[0].txId).toBe(1);
		expect(res.openLots[0].contractedRate?.toFixed()).toBe('0.075');
		expect(res.openLots[0].quantity.toFixed()).toBe('10');
		expect(res.openLots[0].costBasis.toFixed()).toBe('10025');
		expect(res.openLots[0].unitCost.toFixed()).toBe('1002.5');
		expect(res.openQuantity.toFixed()).toBe('10');
		expect(res.remainingCostBasis.toFixed()).toBe('10025');
		expect(res.totalInvested.toFixed()).toBe('10025');
		expect(res.totalFees.toFixed()).toBe('25');
	});

	it('consumes multiple lots in strict FIFO order on partial SELL', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2025-03-03'),
				quantity: d('10'),
				grossAmount: d('11000')
			},
			{
				id: 3,
				type: 'SELL',
				date: toIsoDate('2025-06-02'),
				quantity: d('15'),
				grossAmount: d('18000'),
				taxAmount: d('450'),
				feeAmount: d('10')
			}
		];

		const res = replayLotFifoLedger(txs);

		// Lot 1 (10 @ 1000 = 10000) fully consumed; Lot 2 (5 @ 1100 = 5500) consumed -> allocated = 15500
		expect(res.openLots).toHaveLength(1);
		expect(res.openLots[0].txId).toBe(2);
		expect(res.openLots[0].quantity.toFixed()).toBe('5');
		expect(res.openLots[0].costBasis.toFixed()).toBe('5500');
		expect(res.openLots[0].unitCost.toFixed()).toBe('1100');
		expect(res.openQuantity.toFixed()).toBe('5');
		expect(res.remainingCostBasis.toFixed()).toBe('5500');
		expect(res.totalSalesGross.toFixed()).toBe('18000');
		expect(res.totalSalesNet.toFixed()).toBe('17540');
		expect(res.totalTaxPaid.toFixed()).toBe('450');
		expect(res.realizedGainGross.toFixed()).toBe('2490'); // 18000 - 10 - 15500
	});

	it('closes all remaining lots on MATURITY even when quantity is omitted', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2024-01-02'),
				quantity: d('5'),
				grossAmount: d('5000')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2024-06-03'),
				quantity: d('5'),
				grossAmount: d('5200')
			},
			{
				id: 3,
				type: 'MATURITY',
				date: toIsoDate('2026-01-02'),
				grossAmount: d('12500'),
				taxAmount: d('345')
			}
		];

		const res = replayLotFifoLedger(txs);

		expect(res.openLots).toHaveLength(0);
		expect(res.openQuantity.toFixed()).toBe('0');
		expect(res.remainingCostBasis.toFixed()).toBe('0');
		expect(res.totalSalesGross.toFixed()).toBe('12500');
		expect(res.totalSalesNet.toFixed()).toBe('12155');
		expect(res.realizedGainGross.toFixed()).toBe('2300'); // 12500 - 10200
	});

	it('reduces cost basis proportionally on AMORTIZATION without changing quantity, and floors at zero', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2024-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2024-02-01'),
				quantity: d('10'),
				grossAmount: d('30000')
			},
			// 25% of total cost basis (40000): reduces lot 1 by 2500 and lot 2 by 7500
			{ id: 3, type: 'AMORTIZATION', date: toIsoDate('2025-01-02'), grossAmount: d('10000') },
			// Exceeds remaining 30000 cost basis by 5000 -> floors at 0 and books 5000 realized gain
			{ id: 4, type: 'AMORTIZATION', date: toIsoDate('2025-07-02'), grossAmount: d('35000') }
		];

		const afterFirst = replayLotFifoLedger(txs, toIsoDate('2025-01-02'));
		expect(afterFirst.openQuantity.toFixed()).toBe('20');
		expect(afterFirst.openLots[0].costBasis.toFixed()).toBe('7500');
		expect(afterFirst.openLots[1].costBasis.toFixed()).toBe('22500');
		expect(afterFirst.remainingCostBasis.toFixed()).toBe('30000');
		expect(afterFirst.totalAmortizationsNet.toFixed()).toBe('10000');
		expect(afterFirst.realizedGainGross.toFixed()).toBe('0');

		const afterSecond = replayLotFifoLedger(txs, toIsoDate('2025-07-02'));
		expect(afterSecond.openQuantity.toFixed()).toBe('20');
		expect(afterSecond.remainingCostBasis.toFixed()).toBe('0');
		expect(afterSecond.openLots[0].costBasis.toFixed()).toBe('0');
		expect(afterSecond.openLots[1].costBasis.toFixed()).toBe('0');
		expect(afterSecond.totalAmortizationsNet.toFixed()).toBe('45000');
		expect(afterSecond.realizedGainGross.toFixed()).toBe('5000');
	});

	it('records COUPON income without modifying lot quantity or cost basis', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'COUPON',
				date: toIsoDate('2025-07-02'),
				grossAmount: d('600'),
				taxAmount: d('120'),
				feeAmount: ZERO
			}
		];

		const res = replayLotFifoLedger(txs);

		expect(res.openQuantity.toFixed()).toBe('10');
		expect(res.remainingCostBasis.toFixed()).toBe('10000');
		expect(res.totalCouponsGross.toFixed()).toBe('600');
		expect(res.totalCouponsNet.toFixed()).toBe('480');
		expect(res.totalCashReceivedNet.toFixed()).toBe('480');
		expect(res.totalTaxPaid.toFixed()).toBe('120');
		expect(roundMoney(res.realizedGainGross).toFixed()).toBe('0');
	});

	it('filters by asOfDate and orders same-day events deterministically', () => {
		const txs: LedgerTransaction[] = [
			// Deliberately out of order on the same day
			{
				id: 2,
				type: 'SELL',
				date: toIsoDate('2025-01-02'),
				quantity: d('4'),
				grossAmount: d('4200')
			},
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{ id: 3, type: 'COUPON', date: toIsoDate('2025-06-02'), grossAmount: d('300') }
		];

		const res = replayLotFifoLedger(txs, toIsoDate('2025-01-02'));
		expect(res.openQuantity.toFixed()).toBe('6');
		expect(res.remainingCostBasis.toFixed()).toBe('6000');
		expect(res.totalCouponsGross.toFixed()).toBe('0');
	});

	it('throws when trying to sell more than open quantity', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('5'),
				grossAmount: d('5000')
			},
			{
				id: 2,
				type: 'SELL',
				date: toIsoDate('2025-02-03'),
				quantity: d('6'),
				grossAmount: d('6100')
			}
		];

		expect(() => replayLotFifoLedger(txs)).toThrow(/Insufficient open quantity/);
	});

	it('applies COME_COTAS on Fundos preserving costBasis and tracking prepaid IR credit', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('100'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'COME_COTAS',
				date: toIsoDate('2025-05-30'),
				quantity: d('2'),
				grossAmount: ZERO,
				taxAmount: d('220')
			},
			{
				id: 3,
				type: 'SELL',
				date: toIsoDate('2025-08-01'),
				quantity: d('49'),
				grossAmount: d('5500'),
				taxAmount: d('50')
			}
		];

		const afterComeCotas = replayLotFifoLedger(txs, toIsoDate('2025-05-30'));
		expect(afterComeCotas.openQuantity.toFixed()).toBe('98');
		expect(afterComeCotas.remainingCostBasis.toFixed()).toBe('10000');
		expect(afterComeCotas.openLots[0].taxAlreadyPaid.toFixed()).toBe('220');
		expect(afterComeCotas.totalTaxPaid.toFixed()).toBe('220');

		// Selling half of remaining 98 quotas consumes half of costBasis (5000) and half of taxAlreadyPaid (110)
		const afterPartialSell = replayLotFifoLedger(txs, toIsoDate('2025-08-01'));
		expect(afterPartialSell.openQuantity.toFixed()).toBe('49');
		expect(afterPartialSell.remainingCostBasis.toFixed()).toBe('5000');
		expect(afterPartialSell.openLots[0].taxAlreadyPaid.toFixed()).toBe('110');
	});
});

describe('sampleLotFifoOpenLots', () => {
	it('returns an empty array when dates is empty', () => {
		const res = sampleLotFifoOpenLots(
			[
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-02'),
					quantity: d('10'),
					grossAmount: d('1000')
				}
			],
			[]
		);
		expect(res).toEqual([]);
	});

	it('samples open FIFO lots across dates without mutating earlier snapshots', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('100'),
				grossAmount: d('10000')
			},
			{
				id: 2,
				type: 'COME_COTAS',
				date: toIsoDate('2025-05-30'),
				quantity: d('2'),
				grossAmount: ZERO,
				taxAmount: d('220')
			},
			{
				id: 3,
				type: 'SELL',
				date: toIsoDate('2025-08-01'),
				quantity: d('49'),
				grossAmount: d('5500')
			}
		];

		const samples = sampleLotFifoOpenLots(txs, [
			toIsoDate('2025-02-01'),
			toIsoDate('2025-05-30'),
			toIsoDate('2025-08-01')
		]);

		expect(samples).toHaveLength(3);
		expect(samples[0][0].quantity.toFixed()).toBe('100');
		expect(samples[0][0].taxAlreadyPaid.toFixed()).toBe('0');

		expect(samples[1][0].quantity.toFixed()).toBe('98');
		expect(samples[1][0].costBasis.toFixed()).toBe('10000');
		expect(samples[1][0].taxAlreadyPaid.toFixed()).toBe('220');

		expect(samples[2][0].quantity.toFixed()).toBe('49');
		expect(samples[2][0].costBasis.toFixed()).toBe('5000');
		expect(samples[2][0].taxAlreadyPaid.toFixed()).toBe('110');
	});
});
