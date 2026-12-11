/**
 * Reusable pure ledger transaction fixtures shared across FIFO ledger unit tests.
 */
import type Decimal from 'decimal.js';
import type { LedgerTransaction } from '#lib/finance/transactions';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';

/**
 * Build a 3-event Fundo ledger fixture (BUY → COME_COTAS → partial SELL) for FIFO tests.
 */
export function buildComeCotasSampleLedger(sellTaxAmount?: Decimal): LedgerTransaction[] {
	return [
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
			...(sellTaxAmount ? { taxAmount: sellTaxAmount } : {})
		}
	];
}
