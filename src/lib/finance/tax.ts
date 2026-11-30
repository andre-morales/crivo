import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import { calendarDaysBetween, type IsoDate } from '#lib/utils/date';
import { d, type DecimalInput, dOrZero, maxZero, sum, ZERO } from './decimal';

const IR_BRACKETS = [
	{ maxDays: 180, rate: d('0.225') },
	{ maxDays: 360, rate: d('0.20') },
	{ maxDays: 720, rate: d('0.175') }
] as const;
const IR_FLOOR_LONG = d('0.15');
const IR_FLOOR_SHORT_FUND = d('0.20');
const IR_EQUITY_FLAT = d('0.15');
const IR_FII_FLAT = d('0.20');

export interface LotTaxInput {
	txId: number;
	date: IsoDate;
	remainingCostBasis: DecimalInput;
	currentValue: DecimalInput;
	taxAlreadyPaid?: DecimalInput;
}

export interface LotTaxEstimate {
	txId: number;
	daysHeld: number;
	irRate: Decimal;
	taxableGain: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
}

export interface PositionTaxSummary {
	totalEstimatedIr: Decimal;
	totalNetValue: Decimal;
	lots: LotTaxEstimate[];
}

/**
 * Estimate regressive IR and net redemption value across all open lots of a position.
 */
export function estimatePositionTax(
	lots: readonly LotTaxInput[],
	taxRegime: TaxRegime,
	asOfDate: IsoDate
): PositionTaxSummary {
	const evaluatedLots = lots.map((lot) => estimateLotTax(lot, taxRegime, asOfDate));
	return {
		totalEstimatedIr: sum(evaluatedLots.map((lot) => lot.estimatedIr)),
		totalNetValue: sum(evaluatedLots.map((lot) => lot.netValue)),
		lots: evaluatedLots
	};
}

/**
 * Estimate regressive IR and net value for a single open lot as of `asOfDate`.
 *
 * Uses:
 * - taxableGain = max(0, currentValue + taxAlreadyPaid - remainingCostBasis)
 * - estimatedIr = max(0, taxableGain * irRate - taxAlreadyPaid)
 */
function estimateLotTax(lot: LotTaxInput, taxRegime: TaxRegime, asOfDate: IsoDate): LotTaxEstimate {
	const daysHeld = Math.max(0, calendarDaysBetween(lot.date, asOfDate));
	const irRate = resolveRegressiveIrRate(taxRegime, daysHeld);
	const currentValue = d(lot.currentValue);
	const costBasis = d(lot.remainingCostBasis);
	const taxAlreadyPaid = dOrZero(lot.taxAlreadyPaid);

	const taxableGain = maxZero(currentValue.plus(taxAlreadyPaid).minus(costBasis));
	const estimatedIr = maxZero(taxableGain.times(irRate).minus(taxAlreadyPaid));
	const netValue = currentValue.minus(estimatedIr);

	return {
		txId: lot.txId,
		daysHeld,
		irRate,
		taxableGain,
		estimatedIr,
		netValue
	};
}

/**
 * Resolve the Brazilian IR rate fraction for a tax regime and calendar days held.
 */
export function resolveRegressiveIrRate(taxRegime: TaxRegime, daysHeld: number): Decimal {
	switch (taxRegime) {
		case 'EXEMPT':
			return ZERO;
		case 'EQUITY':
			return IR_EQUITY_FLAT;
		case 'FII':
			return IR_FII_FLAT;
		case 'REGRESSIVE_RF':
		case 'FUND_LONG':
		case 'FUND_SHORT': {
			const bracket = IR_BRACKETS.find((entry) => daysHeld <= entry.maxDays);
			const baseRate = bracket ? bracket.rate : IR_FLOOR_LONG;
			if (taxRegime === 'FUND_SHORT' && baseRate.lt(IR_FLOOR_SHORT_FUND)) {
				return IR_FLOOR_SHORT_FUND;
			}
			return baseRate;
		}
	}
}
