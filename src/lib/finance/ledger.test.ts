import { describe, expect, it } from 'vitest';
import { roundMoney } from './decimal';
import { type LedgerTransaction, replayLotFifoLedger, replayWeightedAverageLedger } from './ledger';

describe('replayLotFifoLedger', () => {
	it('opens a single lot on BUY and includes fees in cost basis', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: '2025-01-10',
				quantity: '10',
				unitPrice: '1000',
				grossAmount: '10000',
				feeAmount: '25',
				contractedRate: '0.075'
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
				date: '2025-01-02',
				quantity: '10',
				grossAmount: '10000'
			},
			{
				id: 2,
				type: 'BUY',
				date: '2025-03-03',
				quantity: '10',
				grossAmount: '11000'
			},
			{
				id: 3,
				type: 'SELL',
				date: '2025-06-02',
				quantity: '15',
				grossAmount: '18000',
				taxAmount: '450',
				feeAmount: '10'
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
			{ id: 1, type: 'BUY', date: '2024-01-02', quantity: '5', grossAmount: '5000' },
			{ id: 2, type: 'BUY', date: '2024-06-03', quantity: '5', grossAmount: '5200' },
			{
				id: 3,
				type: 'MATURITY',
				date: '2026-01-02',
				grossAmount: '12500',
				taxAmount: '345'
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
			{ id: 1, type: 'BUY', date: '2024-01-02', quantity: '10', grossAmount: '10000' },
			{ id: 2, type: 'BUY', date: '2024-02-01', quantity: '10', grossAmount: '30000' },
			// 25% of total cost basis (40000): reduces lot 1 by 2500 and lot 2 by 7500
			{ id: 3, type: 'AMORTIZATION', date: '2025-01-02', grossAmount: '10000' },
			// Exceeds remaining 30000 cost basis by 5000 -> floors at 0 and books 5000 realized gain
			{ id: 4, type: 'AMORTIZATION', date: '2025-07-02', grossAmount: '35000' }
		];

		const afterFirst = replayLotFifoLedger(txs, '2025-01-02');
		expect(afterFirst.openQuantity.toFixed()).toBe('20');
		expect(afterFirst.openLots[0].costBasis.toFixed()).toBe('7500');
		expect(afterFirst.openLots[1].costBasis.toFixed()).toBe('22500');
		expect(afterFirst.remainingCostBasis.toFixed()).toBe('30000');
		expect(afterFirst.totalAmortizationsNet.toFixed()).toBe('10000');
		expect(afterFirst.realizedGainGross.toFixed()).toBe('0');

		const afterSecond = replayLotFifoLedger(txs, '2025-07-02');
		expect(afterSecond.openQuantity.toFixed()).toBe('20');
		expect(afterSecond.remainingCostBasis.toFixed()).toBe('0');
		expect(afterSecond.openLots[0].costBasis.toFixed()).toBe('0');
		expect(afterSecond.openLots[1].costBasis.toFixed()).toBe('0');
		expect(afterSecond.totalAmortizationsNet.toFixed()).toBe('45000');
		expect(afterSecond.realizedGainGross.toFixed()).toBe('5000');
	});

	it('records COUPON income without modifying lot quantity or cost basis', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '10000' },
			{
				id: 2,
				type: 'COUPON',
				date: '2025-07-02',
				grossAmount: '600',
				taxAmount: '120',
				feeAmount: '0'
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
			{ id: 2, type: 'SELL', date: '2025-01-02', quantity: '4', grossAmount: '4200' },
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '10000' },
			{ id: 3, type: 'COUPON', date: '2025-06-02', grossAmount: '300' }
		];

		const res = replayLotFifoLedger(txs, '2025-01-02');
		expect(res.openQuantity.toFixed()).toBe('6');
		expect(res.remainingCostBasis.toFixed()).toBe('6000');
		expect(res.totalCouponsGross.toFixed()).toBe('0');
	});

	it('throws when trying to sell more than open quantity', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '5', grossAmount: '5000' },
			{ id: 2, type: 'SELL', date: '2025-02-03', quantity: '6', grossAmount: '6100' }
		];

		expect(() => replayLotFifoLedger(txs)).toThrow(/Insufficient open quantity/);
	});

	it('applies COME_COTAS on Fundos preserving costBasis and tracking prepaid IR credit', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '100', grossAmount: '10000' },
			{
				id: 2,
				type: 'COME_COTAS',
				date: '2025-05-30',
				quantity: '2',
				grossAmount: '0',
				taxAmount: '220'
			},
			{
				id: 3,
				type: 'SELL',
				date: '2025-08-01',
				quantity: '49',
				grossAmount: '5500',
				taxAmount: '50'
			}
		];

		const afterComeCotas = replayLotFifoLedger(txs, '2025-05-30');
		expect(afterComeCotas.openQuantity.toFixed()).toBe('98');
		expect(afterComeCotas.remainingCostBasis.toFixed()).toBe('10000');
		expect(afterComeCotas.openLots[0].taxAlreadyPaid.toFixed()).toBe('220');
		expect(afterComeCotas.totalTaxPaid.toFixed()).toBe('220');

		// Selling half of remaining 98 quotas consumes half of costBasis (5000) and half of taxAlreadyPaid (110)
		const afterPartialSell = replayLotFifoLedger(txs, '2025-08-01');
		expect(afterPartialSell.openQuantity.toFixed()).toBe('49');
		expect(afterPartialSell.remainingCostBasis.toFixed()).toBe('5000');
		expect(afterPartialSell.openLots[0].taxAlreadyPaid.toFixed()).toBe('110');
	});
});

describe('replayWeightedAverageLedger', () => {
	it('computes Preço Médio Ponderado across multiple buys and partial sell', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: '2025-01-02',
				quantity: '100',
				grossAmount: '10000',
				feeAmount: '10'
			},
			{
				id: 2,
				type: 'BUY',
				date: '2025-02-03',
				quantity: '100',
				grossAmount: '11990',
				feeAmount: '0'
			},
			// Total: 200 units, costBasis = 22000 -> avgCost = 110
			{
				id: 3,
				type: 'SELL',
				date: '2025-03-03',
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
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'DIVIDEND', date: '2025-02-15', grossAmount: '12' },
			{ id: 3, type: 'JCP', date: '2025-03-15', grossAmount: '20', taxAmount: '3' },
			{ id: 4, type: 'AMORTIZATION', date: '2025-04-01', grossAmount: '200' },
			// 10:1 split: 10 units @ cost 800 (avg 80) -> 100 units @ cost 800 (avg 8)
			{ id: 5, type: 'SPLIT', date: '2025-05-01', grossAmount: '0', splitRatio: '10' },
			// 1:5 grupamento: 100 units -> 20 units @ cost 800 (avg 40)
			{ id: 6, type: 'SPLIT', date: '2025-06-01', grossAmount: '0', splitRatio: '0.2' }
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
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'SELL', date: '2025-06-01', quantity: '12', grossAmount: '1500' }
		];

		expect(replayWeightedAverageLedger(txs, '2025-03-01').openQuantity.toFixed()).toBe('10');
		expect(() => replayWeightedAverageLedger(txs)).toThrow(/Insufficient open quantity/);
	});
});
