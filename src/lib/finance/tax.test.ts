import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import { estimateOpenLotsTax, estimatePositionTax, resolveRegressiveIrRate } from './tax';

describe('resolveRegressiveIrRate', () => {
	it('returns 0% for EXEMPT regardless of holding period', () => {
		expect(resolveRegressiveIrRate('EXEMPT', 10).toFixed()).toBe('0');
		expect(resolveRegressiveIrRate('EXEMPT', 1000).toFixed()).toBe('0');
	});

	it('applies standard Brazilian regressive RF brackets at boundary days', () => {
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 180).toFixed(3)).toBe('0.225');
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 181).toFixed(2)).toBe('0.20');
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 360).toFixed(2)).toBe('0.20');
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 361).toFixed(3)).toBe('0.175');
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 720).toFixed(3)).toBe('0.175');
		expect(resolveRegressiveIrRate('REGRESSIVE_RF', 721).toFixed(2)).toBe('0.15');
	});

	it('enforces the 20% floor for FUND_SHORT after 180 days', () => {
		expect(resolveRegressiveIrRate('FUND_SHORT', 180).toFixed(3)).toBe('0.225');
		expect(resolveRegressiveIrRate('FUND_SHORT', 181).toFixed(2)).toBe('0.20');
		expect(resolveRegressiveIrRate('FUND_SHORT', 900).toFixed(2)).toBe('0.20');
	});

	it('applies flat 15% for EQUITY and flat 20% for FII regardless of holding period', () => {
		expect(resolveRegressiveIrRate('EQUITY', 5).toFixed(2)).toBe('0.15');
		expect(resolveRegressiveIrRate('EQUITY', 900).toFixed(2)).toBe('0.15');
		expect(resolveRegressiveIrRate('FII', 5).toFixed(2)).toBe('0.20');
		expect(resolveRegressiveIrRate('FII', 900).toFixed(2)).toBe('0.20');
	});
});

describe('estimatePositionTax', () => {
	it('computes per-lot regressive IR and credits taxAlreadyPaid (come-cotas)', () => {
		const res = estimatePositionTax(
			[
				{
					txId: 1,
					date: toIsoDate('2024-01-01'),
					remainingCostBasis: d('10000'),
					currentValue: d('12000'),
					taxAlreadyPaid: ZERO
				},
				{
					txId: 2,
					date: toIsoDate('2025-10-01'),
					remainingCostBasis: d('5000'),
					currentValue: d('5500'),
					taxAlreadyPaid: d('50')
				}
			],
			'REGRESSIVE_RF',
			toIsoDate('2026-01-10')
		);

		// Lot 1: > 720 days (15% of 2000 = 300) -> net 11700
		expect(res.lots[0].irRate.toFixed(2)).toBe('0.15');
		expect(res.lots[0].estimatedIr.toFixed(2)).toBe('300.00');
		expect(res.lots[0].netValue.toFixed(2)).toBe('11700.00');

		// Lot 2: 101 days (22.5%), taxableGain = 5500 + 50 - 5000 = 550
		// estimatedIr = max(0, 550 * 0.225 - 50) = 123.75 - 50 = 73.75 -> net 5426.25
		expect(res.lots[1].irRate.toFixed(3)).toBe('0.225');
		expect(res.lots[1].taxableGain.toFixed(2)).toBe('550.00');
		expect(res.lots[1].estimatedIr.toFixed(2)).toBe('73.75');
		expect(res.lots[1].netValue.toFixed(2)).toBe('5426.25');

		expect(res.totalEstimatedIr.toFixed(2)).toBe('373.75');
		expect(res.totalNetValue.toFixed(2)).toBe('17126.25');
	});

	it('never produces negative tax on unrealized loss or over-withheld come-cotas', () => {
		const res = estimatePositionTax(
			[
				{
					txId: 1,
					date: toIsoDate('2025-01-01'),
					remainingCostBasis: d('10000'),
					currentValue: d('9500')
				}
			],
			'REGRESSIVE_RF',
			toIsoDate('2025-06-01')
		);

		expect(res.totalEstimatedIr.toFixed(2)).toBe('0.00');
		expect(res.totalNetValue.toFixed(2)).toBe('9500.00');
	});
});

describe('estimateOpenLotsTax', () => {
	it('prices open lots in one pass, credits come-cotas, and exposes totalGrossValue', () => {
		const res = estimateOpenLotsTax(
			[
				{
					txId: 1,
					date: toIsoDate('2025-01-02'),
					quantity: d('100'),
					costBasis: d('10000'),
					taxAlreadyPaid: d('150')
				}
			],
			(lot) => lot.quantity.times('120'),
			'FUND_LONG',
			toIsoDate('2025-08-01')
		);

		// 211 days -> 20% bracket; gross = 12000; taxableGain = 12000 + 150 - 10000 = 2150
		// estimatedIr = 2150 * 0.20 - 150 = 280 -> net = 11720
		expect(res.totalGrossValue.toFixed(2)).toBe('12000.00');
		expect(res.lots[0].currentValue.toFixed(2)).toBe('12000.00');
		expect(res.totalEstimatedIr.toFixed(2)).toBe('280.00');
		expect(res.totalNetValue.toFixed(2)).toBe('11720.00');
	});

	it('returns zero totals for empty lot lists', () => {
		const res = estimateOpenLotsTax([], () => ZERO, 'REGRESSIVE_RF', toIsoDate('2025-08-01'));
		expect(res.totalGrossValue.eq(ZERO)).toBe(true);
		expect(res.totalEstimatedIr.eq(ZERO)).toBe(true);
		expect(res.totalNetValue.eq(ZERO)).toBe(true);
		expect(res.lots).toEqual([]);
	});
});
