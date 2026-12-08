import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { countBusinessDays, listBusinessDays } from '../../calendar';
import { d, roundMoney } from '#lib/utils/decimal';
import { MarketData } from '../../market-data';
import type { LedgerTransaction } from '../../transactions';
import { calculateFixedIncomeCurve, CurveCursor } from './curve';

describe('calculateFixedIncomeCurve', () => {
	it('accrues PRE exactly by (1 + rate)^(du / 252) and ignores brokerage fees in principal', () => {
		// Find a date that is exactly 252 ANBIMA business days after 2025-01-02
		const allDays = listBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2026-02-01'));
		const dateAfter252Du = allDays[251];
		expect(countBusinessDays(toIsoDate('2025-01-02'), dateAfter252Du)).toBe(252);

		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('10'),
				grossAmount: d('10000'),
				feeAmount: d('50')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: txs,
			asOfDate: dateAfter252Du
		});

		expect(res.isEstimated).toBe(false);
		expect(res.dataAvailableUntil).toBeNull();
		expect(roundMoney(res.totalCurveValue).toFixed(2)).toBe('11200.00');
	});

	it('returns exact principal with zero accrual on the purchase date or over a weekend', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-03'),
				quantity: d('1'),
				grossAmount: d('5000')
			} // Friday
		];

		const sameDay = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.10') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-03')
		});
		expect(sameDay.totalCurveValue.toFixed()).toBe('5000');

		const sunday = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.10') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-05')
		});
		expect(sunday.totalCurveValue.toFixed()).toBe('5000');
	});

	it('accrues CDI_PCT across known daily CDI rates and flags stale tail fallback', () => {
		// Business days in (2025-01-02, 2025-01-07]: Fri Jan 3, Mon Jan 6, Tue Jan 7 (3 business days)
		const cdiRates = new Map([
			[toIsoDate('2025-01-03'), d('0.0005')],
			[toIsoDate('2025-01-06'), d('0.0005')]
			// 2025-01-07 intentionally missing to verify fallback to last known rate
		]);

		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('1'),
				grossAmount: d('10000')
			}
		];

		// Exact data up to 2025-01-06 -> not estimated
		const exact = calculateFixedIncomeCurve({
			terms: { indexer: 'CDI_PCT', rate: d('1.10') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-06'),
			marketData: new MarketData({ dailyRates: { CDI: cdiRates } })
		});
		const expectedExact = d('10000').times(d(1).plus(d('0.0005').times('1.10')).pow(2));
		expect(exact.isEstimated).toBe(false);
		expect(exact.dataAvailableUntil).toBe('2025-01-06');
		expect(exact.totalCurveValue.toFixed(10)).toBe(expectedExact.toFixed(10));

		// One missing day (2025-01-07) -> falls back to 2025-01-06 rate and sets isEstimated = true
		const stale = calculateFixedIncomeCurve({
			terms: { indexer: 'CDI_PCT', rate: d('1.10') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-07'),
			marketData: new MarketData({ dailyRates: { CDI: cdiRates } })
		});
		const expectedStale = d('10000').times(d(1).plus(d('0.0005').times('1.10')).pow(3));
		expect(stale.isEstimated).toBe(true);
		expect(stale.dataAvailableUntil).toBe('2025-01-06');
		expect(stale.totalCurveValue.toFixed(10)).toBe(expectedStale.toFixed(10));
	});

	it('falls back to global projection assumption when no CDI history exists', () => {
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('1'),
				grossAmount: d('10000')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'CDI_PCT', rate: d('1.00') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-03'), // 1 business day
			marketData: new MarketData({ assumptions: { CDI: d('0.12') } })
		});

		const expected = d('10000').times(d('1.12').pow(d(1).div(252)));
		expect(res.isEstimated).toBe(true);
		expect(res.dataAvailableUntil).toBeNull();
		expect(res.totalCurveValue.toFixed(10)).toBe(expected.toFixed(10));
	});

	it('accrues IPCA_PLUS across a full month with indexLagMonths and reproduces exact monthly IPCA', () => {
		// All business days of February 2025: (2025-01-31, 2025-02-28]
		const duFeb = countBusinessDays(toIsoDate('2025-01-31'), toIsoDate('2025-02-28'));
		// With indexLagMonths = 1, February 2025 uses January 2025 IPCA ('2025-01-01')
		const ipcaRates = new Map([[toIsoDate('2025-01-01'), d('0.005')]]);

		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-31'),
				quantity: d('1'),
				grossAmount: d('10000')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'IPCA_PLUS', rate: d('0.06'), indexLagMonths: 1 },
			transactions: txs,
			asOfDate: toIsoDate('2025-02-28'),
			marketData: new MarketData({ monthlyRates: { IPCA: ipcaRates } })
		});

		const expected = d('10000')
			.times(d('1.005'))
			.times(d('1.06').pow(d(duFeb).div(252)));

		expect(res.isEstimated).toBe(false);
		expect(res.dataAvailableUntil).toBe('2025-01-01');
		expect(res.totalCurveValue.toFixed(8)).toBe(expected.toFixed(8));
	});

	it('respects per-lot contractedRate overrides across multiple lots', () => {
		// 2 business days: (2025-01-02, 2025-01-06]
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('1'),
				grossAmount: d('10000'),
				contractedRate: d('0.10')
			},
			{
				id: 2,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				quantity: d('1'),
				grossAmount: d('10000'),
				contractedRate: d('0.14')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-06')
		});

		const expectedLot1 = d('10000').times(d('1.10').pow(d(2).div(252)));
		const expectedLot2 = d('10000').times(d('1.14').pow(d(2).div(252)));

		expect(res.lots).toHaveLength(2);
		expect(res.lots[0].rate.toFixed()).toBe('0.1');
		expect(res.lots[1].rate.toFixed()).toBe('0.14');
		expect(res.lots[0].curveValue.toFixed(10)).toBe(expectedLot1.toFixed(10));
		expect(res.lots[1].curveValue.toFixed(10)).toBe(expectedLot2.toFixed(10));
		expect(res.totalCurveValue.toFixed(10)).toBe(expectedLot1.plus(expectedLot2).toFixed(10));
	});

	it('deducts gross COUPON/AMORTIZATION only from lots open on the payout date, then keeps compounding', () => {
		// Timeline:
		// 2025-01-02: BUY Lot 1 (10,000)
		// 2025-01-06 (2 du later): COUPON gross 500 (tax 75) -> deducts 500 from Lot 1 only
		// 2025-01-07 (1 du later): BUY Lot 2 (10,000)
		// 2025-01-08 (1 du later): evaluate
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
				date: toIsoDate('2025-01-06'),
				grossAmount: d('500'),
				taxAmount: d('75')
			},
			{
				id: 3,
				type: 'BUY',
				date: toIsoDate('2025-01-07'),
				quantity: d('10'),
				grossAmount: d('10000')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-08')
		});

		const step1Lot1 = d('10000')
			.times(d('1.12').pow(d(2).div(252)))
			.minus('500');
		const finalLot1 = step1Lot1.times(d('1.12').pow(d(2).div(252))); // Jan 7 + Jan 8
		const finalLot2 = d('10000').times(d('1.12').pow(d(1).div(252))); // Jan 8 only

		expect(res.lots[0].curveValue.toFixed(10)).toBe(finalLot1.toFixed(10));
		expect(res.lots[1].curveValue.toFixed(10)).toBe(finalLot2.toFixed(10));
		expect(res.totalCurveValue.toFixed(10)).toBe(finalLot1.plus(finalLot2).toFixed(10));
	});

	it('accrues IPCA_PLUS across exact anniversary periods (e.g. day 15 NTN-B/CRA and day 31 Feb clamping)', () => {
		// Period (2025-01-15, 2025-02-15] uses Jan 2025 IPCA (lag=0)
		// Period (2025-02-15, 2025-03-15] uses Feb 2025 IPCA (lag=0)
		const ipcaRates = new Map([
			[toIsoDate('2025-01-01'), d('0.004')],
			[toIsoDate('2025-02-01'), d('0.006')]
		]);

		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'BUY',
				date: toIsoDate('2025-01-15'),
				quantity: d('1'),
				grossAmount: d('10000')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'IPCA_PLUS', rate: d('0.065'), indexLagMonths: 0, anniversaryDay: 15 },
			transactions: txs,
			asOfDate: toIsoDate('2025-03-15'),
			marketData: new MarketData({ monthlyRates: { IPCA: ipcaRates } })
		});

		const totalDu = countBusinessDays(toIsoDate('2025-01-15'), toIsoDate('2025-03-15'));
		const expected = d('10000')
			.times(d('1.004'))
			.times(d('1.006'))
			.times(d('1.065').pow(d(totalDu).div(252)));

		expect(res.isEstimated).toBe(false);
		expect(res.totalCurveValue.toFixed(8)).toBe(expected.toFixed(8));

		// Anniversary day 31 clamps cleanly to Feb 28: (2025-01-31, 2025-02-28] = exact 1.004 * spread
		const clampedRes = calculateFixedIncomeCurve({
			terms: { indexer: 'IPCA_PLUS', rate: d('0.06'), indexLagMonths: 0, anniversaryDay: 31 },
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-31'),
					quantity: d('1'),
					grossAmount: d('10000')
				}
			],
			asOfDate: toIsoDate('2025-02-28'),
			marketData: new MarketData({ monthlyRates: { IPCA: ipcaRates } })
		});
		const duClamped = countBusinessDays(toIsoDate('2025-01-31'), toIsoDate('2025-02-28'));
		const expectedClamped = d('10000')
			.times(d('1.004'))
			.times(d('1.06').pow(d(duClamped).div(252)));
		expect(clampedRes.totalCurveValue.toFixed(8)).toBe(expectedClamped.toFixed(8));

		// Derive each lot's anniversary day dynamically from lot.date via useLotDateAnniversary
		const perLotRes = calculateFixedIncomeCurve({
			terms: {
				indexer: 'IPCA_PLUS',
				rate: d('0.06'),
				indexLagMonths: 0,
				anniversaryDay: null,
				useLotDateAnniversary: true
			},
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-10'),
					quantity: d('1'),
					grossAmount: d('10000')
				},
				{
					id: 2,
					type: 'BUY',
					date: toIsoDate('2025-01-15'),
					quantity: d('1'),
					grossAmount: d('10000')
				}
			],
			asOfDate: toIsoDate('2025-02-15'),
			marketData: new MarketData({ monthlyRates: { IPCA: ipcaRates } })
		});
		// Lot 2 held exactly (2025-01-15, 2025-02-15] -> exact Jan IPCA (1.004) * spread
		const duLot2 = countBusinessDays(toIsoDate('2025-01-15'), toIsoDate('2025-02-15'));
		const expectedLot2 = d('10000')
			.times(d('1.004'))
			.times(d('1.06').pow(d(duLot2).div(252)));
		expect(perLotRes.lots[1].curveValue.toFixed(8)).toBe(expectedLot2.toFixed(8));
		// Lot 1 (anniversary day 10) already crossed Feb 10 into Feb IPCA (0.006), so its factor differs from Lot 2
		expect(perLotRes.lots[0].curveValue.gt(perLotRes.lots[1].curveValue)).toBe(true);
	});

	it('scales surviving curve balance proportionally on partial FIFO SELL', () => {
		// 2025-01-02: BUY 10 units @ 10,000
		// 2025-01-06 (2 du): SELL 4 units -> 60% of lot remains
		// 2025-01-07 (1 du): evaluate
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
				type: 'SELL',
				date: toIsoDate('2025-01-06'),
				quantity: d('4'),
				grossAmount: d('4100')
			}
		];

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: txs,
			asOfDate: toIsoDate('2025-01-07')
		});

		// 60% of 10,000 = 6,000 accruing for 3 total business days
		const expected = d('6000').times(d('1.12').pow(d(3).div(252)));
		expect(res.lots).toHaveLength(1);
		expect(res.lots[0].quantity.toFixed()).toBe('6');
		expect(res.totalCurveValue.toFixed(10)).toBe(expected.toFixed(10));
	});

	it('accrues CDI_PLUS by (1 + daily_cdi) * (1 + spread)^(1/252) with fallback', () => {
		// Business days in (2025-01-02, 2025-01-07]: Fri Jan 3, Mon Jan 6, Tue Jan 7 (3 business days)
		const cdiRates = new Map([
			[toIsoDate('2025-01-03'), d('0.0005')],
			[toIsoDate('2025-01-06'), d('0.0005')]
		]);

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'CDI_PLUS', rate: d('0.02') },
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-02'),
					quantity: d('1'),
					grossAmount: d('10000')
				}
			],
			asOfDate: toIsoDate('2025-01-07'),
			marketData: new MarketData({ dailyRates: { CDI: cdiRates } })
		});

		const spreadDaily = d('1.02').pow(d('1').div(252));
		const expected = d('10000')
			.times(d('1.0005').times(spreadDaily))
			.times(d('1.0005').times(spreadDaily))
			.times(d('1.0005').times(spreadDaily));

		expect(res.isEstimated).toBe(true);
		expect(res.dataAvailableUntil).toBe('2025-01-06');
		expect(res.totalCurveValue.toFixed(8)).toBe(expected.toFixed(8));
	});

	it('accrues SELIC_PLUS by (1 + daily_selic) * (1 + spread)^(1/252) and tracks SELIC availability', () => {
		const selicRates = new Map([
			[toIsoDate('2025-01-03'), d('0.00045')],
			[toIsoDate('2025-01-06'), d('0.00045')],
			[toIsoDate('2025-01-07'), d('0.00045')]
		]);

		const res = calculateFixedIncomeCurve({
			terms: { indexer: 'SELIC_PLUS', rate: d('0.0015') },
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-02'),
					quantity: d('1'),
					grossAmount: d('5000')
				}
			],
			asOfDate: toIsoDate('2025-01-07'),
			marketData: new MarketData({ dailyRates: { SELIC: selicRates } })
		});

		const spreadDaily = d('1.0015').pow(d('1').div(252));
		const expected = d('5000').times(d('1.00045').times(spreadDaily).pow(3));

		expect(res.isEstimated).toBe(false);
		expect(res.dataAvailableUntil).toBe('2025-01-07');
		expect(res.totalCurveValue.toFixed(8)).toBe(expected.toFixed(8));
	});
});

describe('CurveCursor', () => {
	it('returns zero curve value and no lots before the first purchase', () => {
		const cursor = new CurveCursor({
			terms: { indexer: 'PRE', rate: d('0.12') },
			transactions: [
				{
					id: 1,
					type: 'BUY',
					date: toIsoDate('2025-01-10'),
					quantity: d('1'),
					grossAmount: d('10000')
				}
			],
			maxDate: toIsoDate('2025-01-15')
		});

		const before = cursor.sampleAt(toIsoDate('2025-01-05'));
		expect(before.totalCurveValue.toFixed()).toBe('0');
		expect(before.lots).toEqual([]);
		expect(before.isEstimated).toBe(false);
	});

	it('matches calculateFixedIncomeCurve across pre-window, on-date, and between-sample events without mutating prior snapshots', () => {
		const cdiRates = new Map([
			[toIsoDate('2025-01-03'), d('0.0005')],
			[toIsoDate('2025-01-06'), d('0.0005')],
			[toIsoDate('2025-01-07'), d('0.0005')],
			[toIsoDate('2025-01-08'), d('0.0005')],
			[toIsoDate('2025-01-09'), d('0.0005')]
			// 2025-01-10 intentionally missing to verify isEstimated flips mid-pass
		]);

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
				date: toIsoDate('2025-01-06'),
				quantity: d('5'),
				grossAmount: d('5000')
			},
			{ id: 3, type: 'COUPON', date: toIsoDate('2025-01-07'), grossAmount: d('300') },
			{
				id: 4,
				type: 'SELL',
				date: toIsoDate('2025-01-08'),
				quantity: d('4'),
				grossAmount: d('4100')
			}
		];

		const sampledDates = [
			toIsoDate('2025-01-06'),
			toIsoDate('2025-01-08'),
			toIsoDate('2025-01-10')
		];
		const marketData = new MarketData({ dailyRates: { CDI: cdiRates } });
		const cursor = new CurveCursor({
			terms: { indexer: 'CDI_PCT', rate: d('1.10') },
			transactions: txs,
			maxDate: sampledDates[sampledDates.length - 1],
			marketData
		});
		const samples = sampledDates.map((date) => cursor.sampleAt(date));

		expect(samples).toHaveLength(sampledDates.length);

		// Earlier snapshot must retain its 2 lots / original quantities even after the later SELL
		expect(samples[0].lots).toHaveLength(2);
		expect(samples[0].lots[0].quantity.toFixed()).toBe('10');
		expect(samples[1].lots[0].quantity.toFixed()).toBe('6');

		for (let i = 0; i < sampledDates.length; i++) {
			const pointEval = calculateFixedIncomeCurve({
				terms: { indexer: 'CDI_PCT', rate: d('1.10') },
				transactions: txs,
				asOfDate: sampledDates[i],
				marketData
			});

			expect(samples[i].totalCurveValue.toFixed(10)).toBe(pointEval.totalCurveValue.toFixed(10));
			expect(samples[i].isEstimated).toBe(pointEval.isEstimated);
			expect(samples[i].lots).toHaveLength(pointEval.lots.length);
		}
	});
});
