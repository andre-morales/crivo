import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { listBusinessDays } from '../../calendar';
import { d } from '#lib/utils/decimal';
import { MarketData } from '../../market-data';
import { projectFixedIncomePosition } from './projection';

describe('projectFixedIncomePosition', () => {
	it('projects PRE over exact 252 ANBIMA business days with regressive IR step-down', () => {
		const days = listBusinessDays(toIsoDate('2025-06-01'), toIsoDate('2026-08-01'));
		const targetDate = days[251]; // exactly 252 business days after 2025-06-01

		// Bought 2025-01-02 (150 days held on 2025-06-01 -> 22.5% today),
		// by targetDate in 2026 it is held > 360 and <= 720 days -> 17.5% IR
		const result = projectFixedIncomePosition({
			indexer: 'PRE',
			taxRegime: 'REGRESSIVE_RF',
			asOfDate: toIsoDate('2025-06-01'),
			targetDate,
			lots: [
				{
					txId: 1,
					date: toIsoDate('2025-01-02'),
					quantity: d('10'),
					costBasis: d('10000'),
					rate: d('0.12'),
					curveValue: d('10500')
				}
			]
		});

		expect(result.businessDays).toBe(252);
		expect(result.assumedIndex).toBeNull();
		expect(result.effectiveAnnualRate?.toFixed(6)).toBe('0.120000');
		expect(result.projectedGrossValue.toFixed(2)).toBe('11760.00'); // 10500 * 1.12
		expect(result.projectedUnitPrice?.toFixed(2)).toBe('1176.00');
		expect(result.lots[0].irRateAtTarget.toFixed(3)).toBe('0.175');
		// Gain = 11760 - 10000 = 1760; IR = 1760 * 0.175 = 308; Net = 11452
		expect(result.projectedEstimatedIr.toFixed(2)).toBe('308.00');
		expect(result.projectedNetValue.toFixed(2)).toBe('11452.00');
	});

	it('projects CDI_PCT, CDI_PLUS, SELIC_PLUS, and IPCA_PLUS over 252 business days', () => {
		const days = listBusinessDays(toIsoDate('2025-01-02'), toIsoDate('2026-02-15'));
		const targetDate = days[251];
		const baseLot = {
			txId: 1,
			date: toIsoDate('2025-01-02'),
			quantity: d('1'),
			costBasis: d('10000'),
			curveValue: d('10000')
		};

		const cdiPct = projectFixedIncomePosition({
			indexer: 'CDI_PCT',
			taxRegime: 'EXEMPT',
			asOfDate: toIsoDate('2025-01-02'),
			targetDate,
			lots: [{ ...baseLot, rate: d('1.10') }],
			marketData: new MarketData({ assumptions: { CDI: d('0.10') } })
		});
		expect(cdiPct.assumedIndex?.indexName).toBe('CDI');
		const dailyCdi = d('1.10').pow(d(1).div(252)).minus(1);
		const expectedCdiPct = d('10000').times(d(1).plus(dailyCdi.times('1.10')).pow(252));
		expect(cdiPct.projectedGrossValue.toFixed(4)).toBe(expectedCdiPct.toFixed(4));
		expect(cdiPct.projectedEstimatedIr.toFixed(2)).toBe('0.00');
		expect(cdiPct.projectedNetValue.toFixed(4)).toBe(expectedCdiPct.toFixed(4));

		const cdiPlus = projectFixedIncomePosition({
			indexer: 'CDI_PLUS',
			taxRegime: 'REGRESSIVE_RF',
			asOfDate: toIsoDate('2025-01-02'),
			targetDate,
			lots: [{ ...baseLot, rate: d('0.02') }],
			marketData: new MarketData({ assumptions: { CDI: d('0.10') } })
		});
		// 1.10 * 1.02 = 1.122 -> 12.20% a.a.
		expect(cdiPlus.projectedGrossValue.toFixed(2)).toBe('11220.00');
		expect(cdiPlus.effectiveAnnualRate?.toFixed(6)).toBe('0.122000');

		const selicPlus = projectFixedIncomePosition({
			indexer: 'SELIC_PLUS',
			taxRegime: 'REGRESSIVE_RF',
			asOfDate: toIsoDate('2025-01-02'),
			targetDate,
			lots: [{ ...baseLot, rate: d('0.005') }],
			marketData: new MarketData({ assumptions: { SELIC: d('0.12') } })
		});
		// 1.12 * 1.005 = 1.1256
		expect(selicPlus.assumedIndex?.indexName).toBe('SELIC');
		expect(selicPlus.projectedGrossValue.toFixed(2)).toBe('11256.00');

		const ipcaPlus = projectFixedIncomePosition({
			indexer: 'IPCA_PLUS',
			taxRegime: 'EXEMPT',
			asOfDate: toIsoDate('2025-01-02'),
			targetDate,
			lots: [{ ...baseLot, rate: d('0.06') }],
			marketData: new MarketData({ assumptions: { IPCA: d('0.045') } })
		});
		// 1.045 * 1.06 = 1.1077
		expect(ipcaPlus.assumedIndex?.indexName).toBe('IPCA');
		expect(ipcaPlus.projectedGrossValue.toFixed(2)).toBe('11077.00');
	});

	it('handles multiple lots with different rates and IR brackets plus amortization-safe returns', () => {
		const result = projectFixedIncomePosition({
			indexer: 'PRE',
			taxRegime: 'REGRESSIVE_RF',
			asOfDate: toIsoDate('2026-01-02'),
			targetDate: toIsoDate('2028-01-03'),
			lots: [
				{
					txId: 1,
					date: toIsoDate('2024-01-02'), // > 720d by 2028 -> 15%
					quantity: d('5'),
					costBasis: d('4000'), // amortized from 5000
					rate: d('0.10'),
					curveValue: d('4800')
				},
				{
					txId: 2,
					date: toIsoDate('2026-07-01'), // ~551d on 2028-01-03 -> 17.5%
					quantity: d('5'),
					costBasis: d('5000'),
					rate: d('0.12'),
					curveValue: d('5000')
				}
			],
			totalInvested: d('10000'),
			returnedCashNet: d('1500')
		});

		expect(result.lots[0].irRateAtTarget.toFixed(3)).toBe('0.150');
		expect(result.lots[1].irRateAtTarget.toFixed(3)).toBe('0.175');
		expect(result.effectiveAnnualRate).not.toBeNull();
		expect(result.effectiveAnnualRate!.gt('0.10')).toBe(true);
		expect(result.effectiveAnnualRate!.lt('0.12')).toBe(true);
		expect(result.projectedTotalReturnGross.toFixed(2)).toBe(
			result.projectedGrossValue.plus('1500').minus('10000').toFixed(2)
		);
		expect(result.projectedTotalReturnNet.toFixed(2)).toBe(
			result.projectedNetValue.plus('1500').minus('10000').toFixed(2)
		);
	});

	it('returns unchanged values when targetDate <= asOfDate and throws on missing assumption', () => {
		const sameDay = projectFixedIncomePosition({
			indexer: 'PRE',
			taxRegime: 'EXEMPT',
			asOfDate: toIsoDate('2026-01-02'),
			targetDate: toIsoDate('2026-01-02'),
			lots: [
				{
					txId: 1,
					date: toIsoDate('2025-01-02'),
					quantity: d('1'),
					costBasis: d('1000'),
					rate: d('0.12'),
					curveValue: d('1120')
				}
			]
		});

		expect(sameDay.businessDays).toBe(0);
		expect(sameDay.effectiveAnnualRate).toBeNull();
		expect(sameDay.projectedGrossValue.toFixed(2)).toBe('1120.00');
		expect(sameDay.projectedAdditionalGrossGain.toFixed(2)).toBe('0.00');

		expect(() =>
			projectFixedIncomePosition({
				indexer: 'IPCA_PLUS',
				taxRegime: 'EXEMPT',
				asOfDate: toIsoDate('2026-01-02'),
				targetDate: toIsoDate('2027-01-02'),
				lots: []
			})
		).toThrow('Premissa global ausente para projeção de IPCA');
	});
});
