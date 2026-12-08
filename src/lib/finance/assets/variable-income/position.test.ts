import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { evaluateVariableIncomePosition } from './position';

describe('evaluateVariableIncomePosition', () => {
	it('evaluates FII with dividends, amortization, 20% IR, and split-adjusted pre-split quote', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('1000')
			},
			{ id: 2, type: 'DIVIDEND', date: toIsoDate('2025-02-15'), grossAmount: d('15') },
			{ id: 3, type: 'AMORTIZATION', date: toIsoDate('2025-03-01'), grossAmount: d('100') },
			// 10:1 split on 2025-05-01 -> 100 quotas, costBasis = 900, avgCost = 9
			{
				id: 4,
				type: 'SPLIT',
				date: toIsoDate('2025-05-01'),
				grossAmount: ZERO,
				splitRatio: d('10')
			}
		];

		// Quote entered BEFORE split (2025-04-01 @ R$ 110) -> adjusted to R$ 11 after 10:1 split
		const pos = evaluateVariableIncomePosition({
			taxRegime: 'FII',
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2025-04-01'), unitPrice: d('110') }],
			asOfDate: toIsoDate('2025-06-01')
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
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('1000'),
				feeAmount: d('10')
			},
			{
				id: 2,
				type: 'JCP',
				date: toIsoDate('2025-04-01'),
				grossAmount: d('100'),
				taxAmount: d('15')
			}
		];

		const unquoted = evaluateVariableIncomePosition({
			taxRegime: 'EQUITY',
			transactions: txs,
			asOfDate: toIsoDate('2025-06-01')
		});
		expect(unquoted.priceSource).toBe('COST_BASIS');
		expect(unquoted.hasMarketValuation).toBe(false);
		expect(unquoted.currentGrossValue.toFixed(2)).toBe('1010.00');
		expect(unquoted.estimatedIr.toFixed(2)).toBe('0.00');

		const quoted = evaluateVariableIncomePosition({
			taxRegime: 'EQUITY',
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2025-06-01'), unitPrice: d('121') }],
			asOfDate: toIsoDate('2025-06-01')
		});
		expect(quoted.priceSource).toBe('MARKET');
		expect(quoted.currentGrossValue.toFixed(2)).toBe('1210.00');
		// Gain = 200, IR 15% = 30 -> Net = 1180
		expect(quoted.estimatedIr.toFixed(2)).toBe('30.00');
		expect(quoted.currentNetValue.toFixed(2)).toBe('1180.00');
	});
});
