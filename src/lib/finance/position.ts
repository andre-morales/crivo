import Decimal from 'decimal.js';
import {
	calculateFixedIncomeCurve,
	type CurveValuationResult,
	type FixedIncomeTermsInput,
	type IndexRateLookup,
	type ProjectionAssumptionsInput
} from './curve';
import { d, ZERO, type DecimalInput } from './decimal';
import { replayLotFifoLedger, type LedgerTransaction, type LotFifoResult } from './ledger';

export interface MarketValuationSnapshot {
	date: string; // YYYY-MM-DD
	unitPrice: DecimalInput;
}

export interface EvaluatedLot {
	txId: number;
	date: string;
	brokerId: number | null;
	quantity: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	rate: Decimal;
	curveValue: Decimal;
	curveUnitPrice: Decimal;
	unrealizedGainCurve: Decimal;
	marketValue: Decimal | null;
	marketDeltaVsCurve: Decimal | null;
}

export interface MarketPositionSummary {
	date: string;
	unitPrice: Decimal;
	totalValue: Decimal;
	deltaVsCurve: Decimal;
	deltaPercentVsCurve: Decimal | null;
	unrealizedGain: Decimal;
	totalReturn: Decimal;
	totalReturnPercent: Decimal | null;
}

export interface FixedIncomePositionSummary {
	asOfDate: string;
	ledger: LotFifoResult;
	curve: CurveValuationResult;
	curveUnitPrice: Decimal | null;
	unrealizedGainCurve: Decimal;
	totalReturnCurve: Decimal;
	totalReturnPercentCurve: Decimal | null;
	market: MarketPositionSummary | null;
	lots: EvaluatedLot[];
}

export interface EvaluateFixedIncomePositionParams {
	terms: FixedIncomeTermsInput;
	transactions: readonly LedgerTransaction[];
	marketValuations?: readonly MarketValuationSnapshot[];
	asOfDate: string;
	indexRates?: IndexRateLookup;
	assumptions?: ProjectionAssumptionsInput;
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
 * Build the Mark-to-Market summary comparing market value against both remaining
 * cost basis and Marcação na Curva.
 */
function buildMarketSummary(
	snapshot: MarketValuationSnapshot,
	ledger: LotFifoResult,
	curve: CurveValuationResult
): MarketPositionSummary {
	const unitPrice = d(snapshot.unitPrice);
	const totalValue = ledger.openQuantity.times(unitPrice);
	const deltaVsCurve = totalValue.minus(curve.totalCurveValue);
	const deltaPercentVsCurve = curve.totalCurveValue.gt(ZERO)
		? deltaVsCurve.div(curve.totalCurveValue)
		: null;
	const unrealizedGain = totalValue.minus(ledger.remainingCostBasis);
	const totalReturn = totalValue
		.plus(ledger.totalCashReceivedNet)
		.plus(ledger.totalSalesNet)
		.minus(ledger.totalInvested);
	const totalReturnPercent = ledger.totalInvested.gt(ZERO)
		? totalReturn.div(ledger.totalInvested)
		: null;

	return {
		date: snapshot.date,
		unitPrice,
		totalValue,
		deltaVsCurve,
		deltaPercentVsCurve,
		unrealizedGain,
		totalReturn,
		totalReturnPercent
	};
}

/**
 * Merge FIFO ledger lots with their corresponding curve valuations and optional
 * market unit price to produce per-lot metrics.
 */
function mergeEvaluatedLots(
	ledger: LotFifoResult,
	curve: CurveValuationResult,
	marketUnitPrice: Decimal | null
): EvaluatedLot[] {
	const curveByTxId = new Map(curve.lots.map((lot) => [lot.txId, lot]));

	return ledger.openLots.map((lot) => {
		const curveLot = curveByTxId.get(lot.txId);
		const curveValue = curveLot ? curveLot.curveValue : ZERO;
		const rate = curveLot ? curveLot.rate : ZERO;
		const curveUnitPrice = lot.quantity.gt(ZERO) ? curveValue.div(lot.quantity) : ZERO;
		const marketValue = marketUnitPrice ? lot.quantity.times(marketUnitPrice) : null;
		const marketDeltaVsCurve = marketValue ? marketValue.minus(curveValue) : null;

		return {
			txId: lot.txId,
			date: lot.date,
			brokerId: lot.brokerId,
			quantity: lot.quantity,
			costBasis: lot.costBasis,
			unitCost: lot.unitCost,
			rate,
			curveValue,
			curveUnitPrice,
			unrealizedGainCurve: curveValue.minus(lot.costBasis),
			marketValue,
			marketDeltaVsCurve
		};
	});
}

/**
 * Evaluate a complete Renda Fixa position as of `asOfDate`, combining LOT_FIFO ledger
 * accounting, ANBIMA 252-day Marcação na Curva, and latest Marcação a Mercado.
 *
 * Total return follows the amortization-safe identity:
 *   currentValue + cashReceivedNet (coupons + amortizations) + salesNet - totalInvested
 */
export function evaluateFixedIncomePosition(
	params: EvaluateFixedIncomePositionParams
): FixedIncomePositionSummary {
	const { terms, transactions, marketValuations = [], asOfDate, indexRates, assumptions } = params;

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

	const unrealizedGainCurve = curve.totalCurveValue.minus(ledger.remainingCostBasis);
	const totalReturnCurve = curve.totalCurveValue
		.plus(ledger.totalCashReceivedNet)
		.plus(ledger.totalSalesNet)
		.minus(ledger.totalInvested);
	const totalReturnPercentCurve = ledger.totalInvested.gt(ZERO)
		? totalReturnCurve.div(ledger.totalInvested)
		: null;

	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const market = latestSnapshot ? buildMarketSummary(latestSnapshot, ledger, curve) : null;
	const lots = mergeEvaluatedLots(ledger, curve, market ? market.unitPrice : null);

	return {
		asOfDate,
		ledger,
		curve,
		curveUnitPrice,
		unrealizedGainCurve,
		totalReturnCurve,
		totalReturnPercentCurve,
		market,
		lots
	};
}
