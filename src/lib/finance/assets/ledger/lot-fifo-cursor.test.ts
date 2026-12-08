import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { LotFifoCursor } from './lot-fifo-cursor';

describe('LotFifoCursor', () => {
	it('returns an empty lot list before the first transaction and respects maxDate', () => {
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
				quantity: d('5'),
				grossAmount: d('500')
			}
		];

		const cursor = new LotFifoCursor(txs, toIsoDate('2025-01-31'));
		expect(cursor.sampleAt(toIsoDate('2025-01-05'))).toEqual([]);
		expect(cursor.sampleAt(toIsoDate('2025-01-10'))).toHaveLength(1);
		expect(cursor.sampleAt(toIsoDate('2025-02-15'))).toHaveLength(1);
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

		const cursor = new LotFifoCursor(txs, toIsoDate('2025-08-01'));
		const febLots = cursor.sampleAt(toIsoDate('2025-02-01'));
		const mayLots = cursor.sampleAt(toIsoDate('2025-05-30'));
		const augLots = cursor.sampleAt(toIsoDate('2025-08-01'));

		expect(febLots[0].quantity.toFixed()).toBe('100');
		expect(febLots[0].taxAlreadyPaid.toFixed()).toBe('0');

		expect(mayLots[0].quantity.toFixed()).toBe('98');
		expect(mayLots[0].costBasis.toFixed()).toBe('10000');
		expect(mayLots[0].taxAlreadyPaid.toFixed()).toBe('220');

		expect(augLots[0].quantity.toFixed()).toBe('49');
		expect(augLots[0].costBasis.toFixed()).toBe('5000');
		expect(augLots[0].taxAlreadyPaid.toFixed()).toBe('110');
	});
});
