import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import {
	calculateFixedIncomeCurve,
	type CurveValuationResult,
	type FixedIncomeTermsInput,
	type IndexRateLookup,
	type ProjectionAssumptionsInput
} from './curve';
import { d, type DecimalInput, ZERO } from './decimal';
import { type LedgerTransaction, type LotFifoResult, replayLotFifoLedger } from './ledger';
import { estimatePositionTax, type PositionTaxSummary } from './tax';
import { buildLedgerCashFlows, calculateXirr } from './xirr';

export interface MarketValuationSnapshot {
	date: string; // YYYY-MM-DD
	unitPrice: DecimalInput;
}

export interface EvaluatedLot {
	txId: number;
	date: string;
	quantity: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	rate: Decimal;
	daysHeld: number;
	irRate: Decimal;
	curveValue: Decimal;
	curveUnitPrice: Decimal;
	unrealizedGainCurve: Decimal;
	estimatedIrCurve: Decimal;
	netCurveValue: Decimal;
	marketValue: Decimal | null;
	marketDeltaVsCurve: Decimal | null;
	estimatedIrMarket: Decimal | null;
	netMarketValue: Decimal | null;
}

export interface MarketPositionSummary {
	date: string;
	unitPrice: Decimal;
	totalValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
	deltaVsCurve: Decimal;
	deltaPercentVsCurve: Decimal | null;
	netDeltaVsCurve: Decimal;
	unrealizedGain: Decimal;
	totalReturn: Decimal;
	totalReturnPercent: Decimal | null;
	netTotalReturn: Decimal;
	netTotalReturnPercent: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
}

export interface FixedIncomePositionSummary {
	asOfDate: string;
	taxRegime: TaxRegime;
	ledger: LotFifoResult;
	curve: CurveValuationResult;
	curveUnitPrice: Decimal | null;
	unrealizedGainCurve: Decimal;
	estimatedIrCurve: Decimal;
	netCurveValue: Decimal;
	totalReturnCurve: Decimal;
	totalReturnPercentCurve: Decimal | null;
	netTotalReturnCurve: Decimal;
	netTotalReturnPercentCurve: Decimal | null;
	xirrCurveGross: Decimal | null;
	xirrCurveNet: Decimal | null;
	market: MarketPositionSummary | null;
	lots: EvaluatedLot[];
}

export interface EvaluateFixedIncomePositionParams {
	terms: FixedIncomeTermsInput;
	taxRegime?: TaxRegime;
	transactions: readonly LedgerTransaction[];
	marketValuations?: readonly MarketValuationSnapshot[];
	asOfDate: string;
	indexRates?: IndexRateLookup;
	assumptions?: ProjectionAssumptionsInput;
}

/**
 * Evaluate a complete Renda Fixa position as of `asOfDate`, combining LOT_FIFO ledger
 * accounting, ANBIMA 252-day Marcação na Curva, latest Marcação a Mercado, and regressive IR.
 *
 * Total return follows the amortization-safe identity:
 *   currentValue + cashReceivedNet (coupons + amortizations) + salesNet - totalInvested
 */
export function evaluateFixedIncomePosition(
	params: EvaluateFixedIncomePositionParams
): FixedIncomePositionSummary {
	const {
		terms,
		taxRegime = 'EXEMPT',
		transactions,
		marketValuations = [],
		asOfDate,
		indexRates,
		assumptions
	} = params;

	const ledger = replayLotFifoLedger(transactions, asOfDate);
	const curve = calculateFixedIncomeCurve({
		terms,
		transactions,
		asOfDate,
		indexRates,
		assumptions
	});

	const curveUnitPrice = ledger.openQuantity.gt(ZERO)
		? curve.totalCurveValue.div(ledger.openQuantity)
		: null;

	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const marketUnitPrice = latestSnapshot ? d(latestSnapshot.unitPrice) : null;

	const curveByTxId = new Map(curve.lots.map((lot) => [lot.txId, lot]));
	const curveTax = estimatePositionTax(
		ledger.openLots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			remainingCostBasis: lot.costBasis,
			currentValue: curveByTxId.get(lot.txId)?.curveValue ?? ZERO,
			taxAlreadyPaid: lot.taxAlreadyPaid
		})),
		taxRegime,
		asOfDate
	);

	const marketTax = marketUnitPrice
		? estimatePositionTax(
				ledger.openLots.map((lot) => ({
					txId: lot.txId,
					date: lot.date,
					remainingCostBasis: lot.costBasis,
					currentValue: lot.quantity.times(marketUnitPrice),
					taxAlreadyPaid: lot.taxAlreadyPaid
				})),
				taxRegime,
				asOfDate
			)
		: null;

	const curveReturns = computePositionReturns(
		curve.totalCurveValue,
		curveTax.totalNetValue,
		ledger
	);
	const xirrCurveGross = calculateXirr(
		buildLedgerCashFlows(transactions, asOfDate, curve.totalCurveValue)
	);
	const xirrCurveNet = curveTax.totalEstimatedIr.isZero()
		? xirrCurveGross
		: calculateXirr(buildLedgerCashFlows(transactions, asOfDate, curveTax.totalNetValue));

	const market = latestSnapshot
		? buildMarketSummary(
				latestSnapshot,
				ledger,
				curve,
				curveTax.totalNetValue,
				marketTax!,
				transactions,
				asOfDate
			)
		: null;
	const lots = mergeEvaluatedLots(ledger, curveByTxId, marketUnitPrice, curveTax, marketTax);

	return {
		asOfDate,
		taxRegime,
		ledger,
		curve,
		curveUnitPrice,
		unrealizedGainCurve: curve.totalCurveValue.minus(ledger.remainingCostBasis),
		estimatedIrCurve: curveTax.totalEstimatedIr,
		netCurveValue: curveTax.totalNetValue,
		totalReturnCurve: curveReturns.totalReturn,
		totalReturnPercentCurve: curveReturns.totalReturnPercent,
		netTotalReturnCurve: curveReturns.netTotalReturn,
		netTotalReturnPercentCurve: curveReturns.netTotalReturnPercent,
		xirrCurveGross,
		xirrCurveNet,
		market,
		lots
	};
}

/**
 * Compute gross and net total return metrics using the amortization-safe identity.
 */
function computePositionReturns(
	grossValue: Decimal,
	netValue: Decimal,
	ledger: LotFifoResult
): {
	totalReturn: Decimal;
	totalReturnPercent: Decimal | null;
	netTotalReturn: Decimal;
	netTotalReturnPercent: Decimal | null;
} {
	const returnedCash = ledger.totalCashReceivedNet.plus(ledger.totalSalesNet);
	const totalReturn = grossValue.plus(returnedCash).minus(ledger.totalInvested);
	const netTotalReturn = netValue.plus(returnedCash).minus(ledger.totalInvested);

	return {
		totalReturn,
		totalReturnPercent: ledger.totalInvested.gt(ZERO)
			? totalReturn.div(ledger.totalInvested)
			: null,
		netTotalReturn,
		netTotalReturnPercent: ledger.totalInvested.gt(ZERO)
			? netTotalReturn.div(ledger.totalInvested)
			: null
	};
}

/**
 * Find the most recent market valuation on or before asOfDate.
 * If multiple snapshots share the same latest date, the last one wins.
 */
function findLatestValuationOnOrBefore(
	valuations: readonly MarketValuationSnapshot[],
	asOfDate: string
): MarketValuationSnapshot | null {
	let latest: MarketValuationSnapshot | null = null;
	for (const val of valuations) {
		if (val.date > asOfDate) continue;
		if (!latest || val.date >= latest.date) {
			latest = val;
		}
	}
	return latest;
}

/**
 * Build the Mark-to-Market summary comparing gross and net market values against
 * remaining cost basis and Marcação na Curva.
 */
function buildMarketSummary(
	snapshot: MarketValuationSnapshot,
	ledger: LotFifoResult,
	curve: CurveValuationResult,
	netCurveValue: Decimal,
	marketTax: PositionTaxSummary,
	transactions: readonly LedgerTransaction[],
	asOfDate: string
): MarketPositionSummary {
	const unitPrice = d(snapshot.unitPrice);
	const totalValue = ledger.openQuantity.times(unitPrice);
	const deltaVsCurve = totalValue.minus(curve.totalCurveValue);
	const deltaPercentVsCurve = curve.totalCurveValue.gt(ZERO)
		? deltaVsCurve.div(curve.totalCurveValue)
		: null;
	const returns = computePositionReturns(totalValue, marketTax.totalNetValue, ledger);
	const xirrGross = calculateXirr(buildLedgerCashFlows(transactions, asOfDate, totalValue));
	const xirrNet = marketTax.totalEstimatedIr.isZero()
		? xirrGross
		: calculateXirr(buildLedgerCashFlows(transactions, asOfDate, marketTax.totalNetValue));

	return {
		date: snapshot.date,
		unitPrice,
		totalValue,
		estimatedIr: marketTax.totalEstimatedIr,
		netValue: marketTax.totalNetValue,
		deltaVsCurve,
		deltaPercentVsCurve,
		netDeltaVsCurve: marketTax.totalNetValue.minus(netCurveValue),
		unrealizedGain: totalValue.minus(ledger.remainingCostBasis),
		totalReturn: returns.totalReturn,
		totalReturnPercent: returns.totalReturnPercent,
		netTotalReturn: returns.netTotalReturn,
		netTotalReturnPercent: returns.netTotalReturnPercent,
		xirrGross,
		xirrNet
	};
}

/**
 * Merge FIFO ledger lots with curve valuations, optional market unit price,
 * and per-lot regressive IR estimates.
 */
function mergeEvaluatedLots(
	ledger: LotFifoResult,
	curveByTxId: ReadonlyMap<number, CurveValuationResult['lots'][number]>,
	marketUnitPrice: Decimal | null,
	curveTax: PositionTaxSummary,
	marketTax: PositionTaxSummary | null
): EvaluatedLot[] {
	const curveTaxByTxId = new Map(curveTax.lots.map((lot) => [lot.txId, lot]));
	const marketTaxByTxId = marketTax ? new Map(marketTax.lots.map((lot) => [lot.txId, lot])) : null;

	return ledger.openLots.map((lot) => {
		const curveLot = curveByTxId.get(lot.txId);
		const curveValue = curveLot?.curveValue ?? ZERO;
		const rate = curveLot?.rate ?? ZERO;
		const curveUnitPrice = lot.quantity.gt(ZERO) ? curveValue.div(lot.quantity) : ZERO;
		const marketValue = marketUnitPrice ? lot.quantity.times(marketUnitPrice) : null;
		const marketDeltaVsCurve = marketValue ? marketValue.minus(curveValue) : null;

		const lotCurveTax = curveTaxByTxId.get(lot.txId)!;
		const lotMarketTax = marketTaxByTxId?.get(lot.txId) ?? null;

		return {
			txId: lot.txId,
			date: lot.date,
			quantity: lot.quantity,
			costBasis: lot.costBasis,
			unitCost: lot.unitCost,
			rate,
			daysHeld: lotCurveTax.daysHeld,
			irRate: lotCurveTax.irRate,
			curveValue,
			curveUnitPrice,
			unrealizedGainCurve: curveValue.minus(lot.costBasis),
			estimatedIrCurve: lotCurveTax.estimatedIr,
			netCurveValue: lotCurveTax.netValue,
			marketValue,
			marketDeltaVsCurve,
			estimatedIrMarket: lotMarketTax?.estimatedIr ?? null,
			netMarketValue: lotMarketTax?.netValue ?? null
		};
	});
}
