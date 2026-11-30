import Decimal from 'decimal.js';
import type { Indexer, IndexName, TaxRegime } from '#lib/server/db/schema';
import { calendarDaysBetween, type IsoDate } from '#lib/utils/date';
import { countBusinessDays } from './calendar';
import { d, type DecimalInput, dOrZero, ONE, sum, ZERO } from '../decimal';
import { MarketData } from '../market-data';
import { ANBIMA_BUSINESS_DAYS_PER_YEAR } from '../rates';
import { estimatePositionTax } from '../tax';

export interface ProjectionLotInput {
	txId: number;
	date: IsoDate;
	quantity: DecimalInput;
	costBasis: DecimalInput;
	rate: DecimalInput;
	curveValue: DecimalInput;
	taxAlreadyPaid?: DecimalInput;
}

export interface ProjectFixedIncomeParams {
	indexer: Indexer;
	taxRegime: TaxRegime;
	asOfDate: IsoDate;
	targetDate: IsoDate;
	lots: readonly ProjectionLotInput[];
	marketData?: MarketData;
	totalInvested?: DecimalInput;
	returnedCashNet?: DecimalInput;
}

export interface ProjectedLot {
	txId: number;
	date: IsoDate;
	quantity: Decimal;
	rate: Decimal;
	effectiveAnnualRate: Decimal;
	daysHeldAtTarget: number;
	irRateAtTarget: Decimal;
	currentCurveValue: Decimal;
	projectedGrossValue: Decimal;
	projectedEstimatedIr: Decimal;
	projectedNetValue: Decimal;
}

export interface FixedIncomeProjectionResult {
	asOfDate: IsoDate;
	targetDate: IsoDate;
	businessDays: number;
	calendarDays: number;
	assumedIndex: { indexName: IndexName; annualRate: Decimal } | null;
	effectiveAnnualRate: Decimal | null;
	currentCurveValue: Decimal;
	projectedGrossValue: Decimal;
	projectedUnitPrice: Decimal | null;
	projectedEstimatedIr: Decimal;
	projectedNetValue: Decimal;
	projectedAdditionalGrossGain: Decimal;
	projectedUnrealizedGainGross: Decimal;
	projectedTotalReturnGross: Decimal;
	projectedTotalReturnPercentGross: Decimal | null;
	projectedTotalReturnNet: Decimal;
	projectedTotalReturnPercentNet: Decimal | null;
	lots: ProjectedLot[];
}

/**
 * Project a Renda Fixa position's current Marcação na Curva forward from `asOfDate`
 * to `targetDate` using ANBIMA 252 business days, global macro assumptions,
 * and per-lot regressive IR evaluated at `targetDate`.
 */
export function projectFixedIncomePosition(
	params: ProjectFixedIncomeParams
): FixedIncomeProjectionResult {
	const {
		indexer,
		taxRegime,
		asOfDate,
		targetDate,
		lots,
		marketData = new MarketData(),
		totalInvested: totalInvestedInput,
		returnedCashNet: returnedCashNetInput
	} = params;

	const businessDays = countBusinessDays(asOfDate, targetDate);
	const calendarDays = Math.max(0, calendarDaysBetween(asOfDate, targetDate));
	const assumedIndex = resolveRequiredAssumption(indexer, marketData);

	const projectedRawLots = lots.map((lot) => {
		const rate = d(lot.rate);
		const currentCurveValue = d(lot.curveValue);
		const effectiveAnnualRate = computeLotEffectiveAnnualRate(
			indexer,
			rate,
			assumedIndex?.annualRate ?? null
		);
		const factor =
			businessDays > 0
				? computeForwardFactor(indexer, rate, assumedIndex?.annualRate ?? null, businessDays)
				: ONE;

		return {
			txId: lot.txId,
			date: lot.date,
			quantity: d(lot.quantity),
			costBasis: d(lot.costBasis),
			rate,
			effectiveAnnualRate,
			currentCurveValue,
			projectedGrossValue: currentCurveValue.times(factor),
			taxAlreadyPaid: dOrZero(lot.taxAlreadyPaid)
		};
	});

	const taxSummary = estimatePositionTax(
		projectedRawLots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			remainingCostBasis: lot.costBasis,
			currentValue: lot.projectedGrossValue,
			taxAlreadyPaid: lot.taxAlreadyPaid
		})),
		taxRegime,
		targetDate
	);
	const taxByTxId = new Map(taxSummary.lots.map((entry) => [entry.txId, entry]));

	const evaluatedLots: ProjectedLot[] = projectedRawLots.map((lot) => {
		const lotTax = taxByTxId.get(lot.txId)!;
		return {
			txId: lot.txId,
			date: lot.date,
			quantity: lot.quantity,
			rate: lot.rate,
			effectiveAnnualRate: lot.effectiveAnnualRate,
			daysHeldAtTarget: lotTax.daysHeld,
			irRateAtTarget: lotTax.irRate,
			currentCurveValue: lot.currentCurveValue,
			projectedGrossValue: lot.projectedGrossValue,
			projectedEstimatedIr: lotTax.estimatedIr,
			projectedNetValue: lotTax.netValue
		};
	});

	const currentCurveValue = sum(evaluatedLots.map((lot) => lot.currentCurveValue));
	const projectedGrossValue = sum(evaluatedLots.map((lot) => lot.projectedGrossValue));
	const totalQuantity = sum(evaluatedLots.map((lot) => lot.quantity));
	const remainingCostBasis = sum(projectedRawLots.map((lot) => lot.costBasis));

	const projectedUnitPrice = totalQuantity.gt(ZERO) ? projectedGrossValue.div(totalQuantity) : null;

	const effectiveAnnualRate =
		businessDays > 0 && currentCurveValue.gt(ZERO)
			? projectedGrossValue
					.div(currentCurveValue)
					.pow(ANBIMA_BUSINESS_DAYS_PER_YEAR.div(businessDays))
					.minus(ONE)
			: null;

	const totalInvested =
		totalInvestedInput !== undefined ? d(totalInvestedInput) : remainingCostBasis;
	const returnedCashNet = returnedCashNetInput !== undefined ? d(returnedCashNetInput) : ZERO;

	const projectedTotalReturnGross = projectedGrossValue.plus(returnedCashNet).minus(totalInvested);
	const projectedTotalReturnNet = taxSummary.totalNetValue
		.plus(returnedCashNet)
		.minus(totalInvested);

	return {
		asOfDate,
		targetDate,
		businessDays,
		calendarDays,
		assumedIndex,
		effectiveAnnualRate,
		currentCurveValue,
		projectedGrossValue,
		projectedUnitPrice,
		projectedEstimatedIr: taxSummary.totalEstimatedIr,
		projectedNetValue: taxSummary.totalNetValue,
		projectedAdditionalGrossGain: projectedGrossValue.minus(currentCurveValue),
		projectedUnrealizedGainGross: projectedGrossValue.minus(remainingCostBasis),
		projectedTotalReturnGross,
		projectedTotalReturnPercentGross: totalInvested.gt(ZERO)
			? projectedTotalReturnGross.div(totalInvested)
			: null,
		projectedTotalReturnNet,
		projectedTotalReturnPercentNet: totalInvested.gt(ZERO)
			? projectedTotalReturnNet.div(totalInvested)
			: null,
		lots: evaluatedLots
	};
}

/**
 * Resolve the required macro index assumption for a given Renda Fixa indexer.
 * Throws a clear error if a non-PRE asset is missing its required assumption.
 */
function resolveRequiredAssumption(
	indexer: Indexer,
	marketData: MarketData
): { indexName: IndexName; annualRate: Decimal } | null {
	let indexName: IndexName | null = null;
	switch (indexer) {
		case 'PRE':
			return null;
		case 'CDI_PCT':
		case 'CDI_PLUS':
			indexName = 'CDI';
			break;
		case 'SELIC_PLUS':
			indexName = 'SELIC';
			break;
		case 'IPCA_PLUS':
			indexName = 'IPCA';
			break;
	}

	const annualRate = marketData.getAssumption(indexName);
	if (annualRate === null) {
		throw new Error(`Premissa global ausente para projeção de ${indexName}`);
	}
	return { indexName, annualRate };
}

/**
 * Compute the effective annual gross rate of a single lot under the assumed macro rate.
 */
function computeLotEffectiveAnnualRate(
	indexer: Indexer,
	lotRate: Decimal,
	assumedAnnualRate: Decimal | null
): Decimal {
	switch (indexer) {
		case 'PRE':
			return lotRate;
		case 'CDI_PCT': {
			const dailyCdi = ONE.plus(assumedAnnualRate!)
				.pow(ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR))
				.minus(ONE);
			return ONE.plus(dailyCdi.times(lotRate)).pow(ANBIMA_BUSINESS_DAYS_PER_YEAR).minus(ONE);
		}
		case 'CDI_PLUS':
		case 'SELIC_PLUS':
		case 'IPCA_PLUS':
			return ONE.plus(assumedAnnualRate!).times(ONE.plus(lotRate)).minus(ONE);
	}
}

/**
 * Compute the forward compounding factor over `businessDays` ANBIMA business days (252 d.u./ano).
 */
function computeForwardFactor(
	indexer: Indexer,
	lotRate: Decimal,
	assumedAnnualRate: Decimal | null,
	businessDays: number
): Decimal {
	const duExponent = new Decimal(businessDays).div(ANBIMA_BUSINESS_DAYS_PER_YEAR);

	switch (indexer) {
		case 'PRE':
			return ONE.plus(lotRate).pow(duExponent);
		case 'CDI_PCT': {
			const dailyCdi = ONE.plus(assumedAnnualRate!)
				.pow(ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR))
				.minus(ONE);
			return ONE.plus(dailyCdi.times(lotRate)).pow(businessDays);
		}
		case 'CDI_PLUS':
		case 'SELIC_PLUS':
		case 'IPCA_PLUS': {
			const combinedAnnual = ONE.plus(assumedAnnualRate!).times(ONE.plus(lotRate));
			return combinedAnnual.pow(duExponent);
		}
	}
}
