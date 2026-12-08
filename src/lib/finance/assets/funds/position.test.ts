import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { evaluateFundPosition } from './position';

describe('evaluateFundPosition', () => {
	it('credits prepaid COME_COTAS IR on both early (22.5%) and long-term (15%) redemption', () => {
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
				taxAmount: d('150')
			}
		];

		// 2025-06-01: 150 days held (22.5% bracket). Quota = 112.244898 -> gross = 98 * 112.244898 = 11,000
		// Taxable gain = 11000 + 150 - 10000 = 1150; gross IR = 1150 * 0.225 = 258.75; remaining IR = 108.75
		const early = evaluateFundPosition({
			taxRegime: 'FUND_LONG',
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2025-06-01'), unitPrice: d(11000).div(98) }],
			asOfDate: toIsoDate('2025-06-01')
		});

		expect(early.priceSource).toBe('MARKET');
		expect(early.totalTaxAlreadyPaid.toFixed(2)).toBe('150.00');
		expect(early.lots[0].irRate.toFixed(3)).toBe('0.225');
		expect(early.estimatedIr.toFixed(2)).toBe('108.75');
		expect(early.currentNetValue.toFixed(2)).toBe('10891.25');

		// 2027-02-01: > 720 days (15% bracket). Gross = 11,000, taxableGain = 1150 -> 15% = 172.50 - 150 = 22.50
		const longTerm = evaluateFundPosition({
			taxRegime: 'FUND_LONG',
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2027-02-01'), unitPrice: d(11000).div(98) }],
			asOfDate: toIsoDate('2027-02-01')
		});
		expect(longTerm.lots[0].irRate.toFixed(2)).toBe('0.15');
		expect(longTerm.estimatedIr.toFixed(2)).toBe('22.50');
	});
});
