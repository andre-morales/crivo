import { describe, expect, it } from 'vitest';
import type { LedgerTransaction } from './ledger';
import { evaluateFundPosition, evaluateVariableIncomePosition } from './variable-position';

describe('evaluateVariableIncomePosition', () => {
	it('evaluates FII with dividends, amortization, 20% IR, and split-adjusted pre-split quote', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '1000' },
			{ id: 2, type: 'DIVIDEND', date: '2025-02-15', grossAmount: '15' },
			{ id: 3, type: 'AMORTIZATION', date: '2025-03-01', grossAmount: '100' },
			// 10:1 split on 2025-05-01 -> 100 quotas, costBasis = 900, avgCost = 9
			{ id: 4, type: 'SPLIT', date: '2025-05-01', grossAmount: '0', splitRatio: '10' }
		];

		// Quote entered BEFORE split (2025-04-01 @ R$ 110) -> adjusted to R$ 11 after 10:1 split
		const pos = evaluateVariableIncomePosition({
			taxRegime: 'FII',
			transactions: txs,
			marketValuations: [{ date: '2025-04-01', unitPrice: '110' }],
			asOfDate: '2025-06-01'
		});

		expect(pos.priceSource).toBe('MARKET');
		expect(pos.currentUnitPrice?.toFixed(2)).toBe('11.00');
		expect(pos.currentGrossValue.toFixed(2)).toBe('1100.00');
		expect(pos.unrealizedGain.toFixed(2)).toBe('200.00'); // 1100 - 900
		expect(pos.irRate.toFixed(2)).toBe('0.20');
		expect(pos.estimatedIr.toFixed(2)).toBe('40.00'); // 20% of 200
		expect(pos.currentNetValue.toFixed(2)).toBe('1060.00');
		// Total return gross = 1100 + 115 - 1000 = 215
		expect(pos.totalReturnGross.toFixed(2)).toBe('215.00');
		expect(pos.totalReturnNet.toFixed(2)).toBe('175.00');
		expect(pos.xirrGross).not.toBeNull();
	});

	it('falls back to cost basis when unquoted and applies 15% EQUITY IR', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: '2025-01-02',
				quantity: '10',
				grossAmount: '1000',
				feeAmount: '10'
			},
			{ id: 2, type: 'JCP', date: '2025-04-01', grossAmount: '100', taxAmount: '15' }
		];

		const unquoted = evaluateVariableIncomePosition({
			taxRegime: 'EQUITY',
			transactions: txs,
			asOfDate: '2025-06-01'
		});
		expect(unquoted.priceSource).toBe('COST_BASIS');
		expect(unquoted.hasMarketValuation).toBe(false);
		expect(unquoted.currentGrossValue.toFixed(2)).toBe('1010.00');
		expect(unquoted.estimatedIr.toFixed(2)).toBe('0.00');

		const quoted = evaluateVariableIncomePosition({
			taxRegime: 'EQUITY',
			transactions: txs,
			marketValuations: [{ date: '2025-06-01', unitPrice: '121' }],
			asOfDate: '2025-06-01'
		});
		expect(quoted.priceSource).toBe('MARKET');
		expect(quoted.currentGrossValue.toFixed(2)).toBe('1210.00');
		// Gain = 200, IR 15% = 30 -> Net = 1180
		expect(quoted.estimatedIr.toFixed(2)).toBe('30.00');
		expect(quoted.currentNetValue.toFixed(2)).toBe('1180.00');
	});
});

describe('evaluateFundPosition', () => {
	it('credits prepaid COME_COTAS IR on both early (22.5%) and long-term (15%) redemption', () => {
		const txs: LedgerTransaction[] = [
			{ id: 1, type: 'BUY', date: '2025-01-02', quantity: '100', grossAmount: '10000' },
			{
				id: 2,
				type: 'COME_COTAS',
				date: '2025-05-30',
				quantity: '2',
				grossAmount: '0',
				taxAmount: '150'
			}
		];

		// 2025-06-01: 150 days held (22.5% bracket). Quota = 112.244898 -> gross = 98 * 112.244898 = 11,000
		// Taxable gain = 11000 + 150 - 10000 = 1150; gross IR = 1150 * 0.225 = 258.75; remaining IR = 108.75
		const early = evaluateFundPosition({
			taxRegime: 'FUND_LONG',
			transactions: txs,
			marketValuations: [{ date: '2025-06-01', unitPrice: String(11000 / 98) }],
			asOfDate: '2025-06-01'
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
			marketValuations: [{ date: '2027-02-01', unitPrice: String(11000 / 98) }],
			asOfDate: '2027-02-01'
		});
		expect(longTerm.lots[0].irRate.toFixed(2)).toBe('0.15');
		expect(longTerm.estimatedIr.toFixed(2)).toBe('22.50');
	});
});
