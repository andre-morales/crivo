import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { listBusinessDays } from '../../calendar';
import { d, roundMoney } from '../../decimal';
import type { LedgerTransaction } from '../../transactions';
import { evaluateFixedIncomePosition } from './position';

describe('evaluateFixedIncomePosition', () => {
	it('computes Curva vs Mercado side-by-side with amortization-safe total return', () => {
		// 2025-01-02: BUY 10 units @ R$ 1.000 = R$ 10.000 (PRE 12% a.a.)
		// Mid-year (~126 du): AMORTIZATION R$ 4.000 + COUPON R$ 500
		// 252 du later: evaluate with Market PU = R$ 650 (Market Value = R$ 6.500)
		const allDays = listBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2026-02-01'));
		const midDate = allDays[125];
		const endDate = allDays[251];

		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			},
			{ id: 2, type: 'AMORTIZATION', date: midDate, grossAmount: d('4000') },
			{ id: 3, type: 'COUPON', date: midDate, grossAmount: d('500') }
		];

		const pos = evaluateFixedIncomePosition({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: txs,
			marketValuations: [
				{ date: midDate, unitPrice: d('600') },
				{ date: endDate, unitPrice: d('650') }
			],
			asOfDate: endDate
		});

		// Remaining cost basis dropped from 10,000 to 6,000 due to 4,000 amortization
		expect(pos.ledger.remainingCostBasis.toFixed()).toBe('6000');
		expect(pos.ledger.totalCashReceivedNet.toFixed()).toBe('4500');

		// Curve value should be positive and > 6,000 (it grew for 126du, lost 4,500, grew another 126du)
		expect(pos.curve.totalCurveValue.gt('6000')).toBe(true);

		// Total return on curve must include returned cash (amortization + coupon) so it is positive (~10%)
		const expectedTotalReturnCurve = pos.curve.totalCurveValue.plus('4500').minus('10000');
		expect(pos.totalReturnCurve.toFixed(8)).toBe(expectedTotalReturnCurve.toFixed(8));
		expect(pos.totalReturnCurve.gt('800')).toBe(true);

		// Market valuation uses latest snapshot on endDate: 10 * 650 = 6,500
		expect(pos.market).not.toBeNull();
		expect(pos.market!.totalValue.toFixed()).toBe('6500');
		expect(pos.market!.unrealizedGain.toFixed()).toBe('500'); // 6,500 - 6,000
		expect(pos.market!.totalReturn.toFixed()).toBe('1000'); // 6,500 + 4,500 - 10,000
		expect(roundMoney(pos.market!.deltaVsCurve).toFixed(2)).toBe(
			roundMoney(pos.market!.totalValue.minus(pos.curve.totalCurveValue)).toFixed(2)
		);
		expect(pos.lots).toHaveLength(1);
		expect(pos.lots[0].marketValue?.toFixed()).toBe('6500');
	});

	it('handles missing or future-only market valuations cleanly', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('5'),
				grossAmount: d('5000')
			}
		];

		const pos = evaluateFixedIncomePosition({
			terms: { indexer: 'PRE', rate: d('0.10') },
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2025-06-01'), unitPrice: d('1050') }],
			asOfDate: toIsoDate('2025-02-03')
		});

		expect(pos.market).toBeNull();
		expect(pos.lots[0].marketValue).toBeNull();
		expect(pos.lots[0].marketDeltaVsCurve).toBeNull();
		expect(pos.curveUnitPrice?.gt('1000')).toBe(true);
	});

	it('computes Líquido na Curva and Líquido a Mercado using regressive IR per lot', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000')
			}
		];

		// Held 150 days (<= 180 -> 22.5% IR), Market PU = 1100 (Market = 11,000, gain = 1,000 -> IR = 225, Net = 10,775)
		const pos = evaluateFixedIncomePosition({
			terms: { indexer: 'PRE', rate: d('0.10') },
			taxRegime: 'REGRESSIVE_RF',
			transactions: txs,
			marketValuations: [{ date: toIsoDate('2025-06-01'), unitPrice: d('1100') }],
			asOfDate: toIsoDate('2025-06-01')
		});

		expect(pos.lots[0].daysHeld).toBe(150);
		expect(pos.lots[0].irRate.toFixed(3)).toBe('0.225');
		expect(pos.market?.estimatedIr.toFixed(2)).toBe('225.00');
		expect(pos.market?.netValue.toFixed(2)).toBe('10775.00');
		expect(pos.market?.netTotalReturn.toFixed(2)).toBe('775.00');
		expect(pos.netCurveValue.toFixed(2)).toBe(
			pos.curve.totalCurveValue.minus(pos.estimatedIrCurve).toFixed(2)
		);
		expect(pos.xirrCurveGross).not.toBeNull();
		expect(pos.xirrCurveNet).not.toBeNull();
		expect(pos.xirrCurveNet!.lt(pos.xirrCurveGross!)).toBe(true);
		expect(pos.market?.xirrGross).not.toBeNull();
		expect(pos.market?.xirrNet).not.toBeNull();
		expect(pos.market!.xirrNet!.lt(pos.market!.xirrGross!)).toBe(true);
	});

	it('computes realized XIRR for matured positions and returns null on same-day BUY', () => {
		const sameDay = evaluateFixedIncomePosition({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-02'),
					quantity: d('10'),
					grossAmount: d('10000')
				}
			],
			asOfDate: toIsoDate('2025-01-02')
		});
		expect(sameDay.xirrCurveGross).toBeNull();
		expect(sameDay.xirrCurveNet).toBeNull();

		const matured = evaluateFixedIncomePosition({
			terms: { indexer: 'PRE', rate: d('0.12') },
			taxRegime: 'EXEMPT',
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-01'),
					quantity: d('10'),
					grossAmount: d('10000')
				},
				{ id: 2, type: 'MATURITY', date: toIsoDate('2026-01-01'), grossAmount: d('11200') }
			],
			asOfDate: toIsoDate('2026-01-15')
		});
		expect(matured.ledger.openQuantity.isZero()).toBe(true);
		expect(matured.xirrCurveGross?.toFixed(6)).toBe('0.120000');
		expect(matured.xirrCurveNet?.toFixed(6)).toBe('0.120000');
	});
});
