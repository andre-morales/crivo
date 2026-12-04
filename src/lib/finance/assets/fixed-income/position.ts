import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '../../decimal';
import type { MarketData } from '../../market-data';
import { computePositionReturns } from '../../returns';
import { estimateOpenLotsTax, type PositionTaxSummary } from '../../tax';
import type { LedgerTransaction } from '../../transactions';
import { findLatestValuationOnOrBefore, type MarketValuationSnapshot } from '../../valuation';
import { calculateGrossAndNetXirr } from '../../xirr';
import { type LotFifoResult, replayLotFifoLedger } from '../ledger/lot-fifo';
import {
	calculateFixedIncomeCurve,
	type CurveValuationResult,
	type FixedIncomeTermsInput
} from './curve';

export interface FixedIncomePositionSummary {
	asOfDate: IsoDate;
	taxRegime: TaxRegime;
	ledger: LotFifoResult;
	curve: CurvePositionSummary;
	market: MarketPositionSummary | null;
	lots: EvaluatedLot[];
}

interface CurvePositionSummary extends FixedIncomeValuationSummary {
	isEstimated: boolean;
	dataAvailableUntil: IsoDate | null;
}

interface MarketPositionSummary extends FixedIncomeValuationSummary {
	date: IsoDate;
	unitPrice: Decimal;
	deltaVsCurve: Decimal;
	deltaPercentVsCurve: Decimal | null;
	netDeltaVsCurve: Decimal;
}

interface FixedIncomeValuationSummary {
	unitPrice: Decimal | null;
	grossValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
	unrealizedGain: Decimal;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
}

interface EvaluatedLot {
	txId: number;
	date: IsoDate;
	quantity: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	rate: Decimal;
	daysHeld: number;
	irRate: Decimal;
	curve: EvaluatedLotCurve;
	market: EvaluatedLotMarket | null;
}

interface EvaluatedLotCurve extends EvaluatedLotValuation {
	unitPrice: Decimal;
	unrealizedGain: Decimal;
}

interface EvaluatedLotMarket extends EvaluatedLotValuation {
	deltaVsCurve: Decimal;
}

interface EvaluatedLotValuation {
	grossValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
}

interface EvaluateFixedIncomePositionParams {
	terms: FixedIncomeTermsInput;
	taxRegime?: TaxRegime;
	transactions: readonly LedgerTransaction[];
	marketValuations?: readonly MarketValuationSnapshot[];
	asOfDate: IsoDate;
	marketData?: MarketData;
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
		marketData
	} = params;

	const ledger = replayLotFifoLedger(transactions, asOfDate);
	const rawCurve = calculateFixedIncomeCurve({
		terms,
		transactions,
		asOfDate,
		marketData
	});

	const curveUnitPrice = ledger.openQuantity.gt(ZERO)
		? rawCurve.totalCurveValue.div(ledger.openQuantity)
		: null;

	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const marketUnitPrice = latestSnapshot ? latestSnapshot.unitPrice : null;

	const curveByTxId = new Map(rawCurve.lots.map((lot) => [lot.txId, lot]));
	const curveTax = estimateOpenLotsTax(
		ledger.openLots,
		(lot) => curveByTxId.get(lot.txId)?.curveValue ?? ZERO,
		taxRegime,
		asOfDate
	);
	const marketTax = marketUnitPrice
		? estimateOpenLotsTax(
				ledger.openLots,
				(lot) => lot.quantity.times(marketUnitPrice),
				taxRegime,
				asOfDate
			)
		: null;

	const curve: CurvePositionSummary = {
		...buildValuationSummary(
			rawCurve.totalCurveValue,
			curveUnitPrice,
			curveTax,
			ledger,
			transactions,
			asOfDate
		),
		isEstimated: rawCurve.isEstimated,
		dataAvailableUntil: rawCurve.dataAvailableUntil
	};

	const market = latestSnapshot
		? buildMarketSummary(latestSnapshot, ledger, curve, marketTax!, transactions, asOfDate)
		: null;
	const lots = mergeEvaluatedLots(ledger, curveByTxId, marketUnitPrice, curveTax, marketTax);

	return {
		asOfDate,
		taxRegime,
		ledger,
		curve,
		market,
		lots
	};
}

/**
 * Build the Mark-to-Market summary comparing gross and net market values against
 * remaining cost basis and Marcação na Curva.
 */
function buildMarketSummary(
	snapshot: MarketValuationSnapshot,
	ledger: LotFifoResult,
	curve: CurvePositionSummary,
	marketTax: PositionTaxSummary,
	transactions: readonly LedgerTransaction[],
	asOfDate: IsoDate
): MarketPositionSummary {
	const unitPrice = snapshot.unitPrice;
	const grossValue = ledger.openQuantity.times(unitPrice);
	const deltaVsCurve = grossValue.minus(curve.grossValue);
	const deltaPercentVsCurve = curve.grossValue.gt(ZERO) ? deltaVsCurve.div(curve.grossValue) : null;

	return {
		...buildValuationSummary(grossValue, unitPrice, marketTax, ledger, transactions, asOfDate),
		date: snapshot.date,
		unitPrice,
		deltaVsCurve,
		deltaPercentVsCurve,
		netDeltaVsCurve: marketTax.totalNetValue.minus(curve.netValue)
	};
}

/**
 * Build the shared valuation metrics (gross/net value, IR, unrealized gain,
 * total return, and XIRR) for either Curve or Market valuation basis.
 */
function buildValuationSummary(
	grossValue: Decimal,
	unitPrice: Decimal | null,
	tax: PositionTaxSummary,
	ledger: LotFifoResult,
	transactions: readonly LedgerTransaction[],
	asOfDate: IsoDate
): FixedIncomeValuationSummary {
	const returns = computePositionReturns(grossValue, tax.totalNetValue, ledger);
	const { xirrGross, xirrNet } = calculateGrossAndNetXirr(
		transactions,
		asOfDate,
		grossValue,
		tax.totalNetValue,
		tax.totalEstimatedIr
	);

	return {
		unitPrice,
		grossValue,
		estimatedIr: tax.totalEstimatedIr,
		netValue: tax.totalNetValue,
		unrealizedGain: grossValue.minus(ledger.remainingCostBasis),
		...returns,
		xirrGross,
		xirrNet
	};
}

/**
 * Merge FIFO ledger lots with curve valuations, optional market unit price,
 * and per-lot regressive IR estimates into symmetrical curve/market objects.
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
		const curveGross = curveLot?.curveValue ?? ZERO;
		const rate = curveLot?.rate ?? ZERO;
		const curveUnitPrice = lot.quantity.gt(ZERO) ? curveGross.div(lot.quantity) : ZERO;
		const lotCurveTax = curveTaxByTxId.get(lot.txId)!;

		const marketGross = marketUnitPrice ? lot.quantity.times(marketUnitPrice) : null;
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
			curve: {
				unitPrice: curveUnitPrice,
				grossValue: curveGross,
				unrealizedGain: curveGross.minus(lot.costBasis),
				estimatedIr: lotCurveTax.estimatedIr,
				netValue: lotCurveTax.netValue
			},
			market:
				marketGross && lotMarketTax
					? {
							grossValue: marketGross,
							deltaVsCurve: marketGross.minus(curveGross),
							estimatedIr: lotMarketTax.estimatedIr,
							netValue: lotMarketTax.netValue
						}
					: null
		};
	});
}
