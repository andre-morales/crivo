/**
 * Position evaluation engine for Renda Variável (FII, ETF, Ação) using
 * Preço Médio Ponderado and Fundos using LOT_FIFO with come-cotas credit.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import { d, ONE, ZERO } from './decimal';
import {
	type LedgerTransaction,
	type LotFifoResult,
	replayLotFifoLedger,
	replayWeightedAverageLedger,
	type WeightedAverageResult
} from './ledger';
import type { MarketValuationSnapshot } from './position';
import { estimatePositionTax } from './tax';
import { buildLedgerCashFlows, calculateXirr } from './xirr';

export type PriceSource = 'MARKET' | 'COST_BASIS' | 'CLOSED';

export interface VariableIncomePositionSummary {
	asOfDate: string;
	taxRegime: TaxRegime;
	ledger: WeightedAverageResult;
	priceSource: PriceSource;
	hasMarketValuation: boolean;
	quoteDate: string | null;
	currentUnitPrice: Decimal | null;
	currentGrossValue: Decimal;
	unrealizedGain: Decimal;
	unrealizedGainPercent: Decimal | null;
	irRate: Decimal;
	estimatedIr: Decimal;
	currentNetValue: Decimal;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
}

export interface EvaluatedFundLot {
	txId: number;
	date: string;
	quantity: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	taxAlreadyPaid: Decimal;
	daysHeld: number;
	irRate: Decimal;
	currentValue: Decimal;
	unrealizedGain: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
}

export interface FundPositionSummary {
	asOfDate: string;
	taxRegime: TaxRegime;
	ledger: LotFifoResult;
	priceSource: PriceSource;
	hasMarketValuation: boolean;
	quoteDate: string | null;
	currentUnitPrice: Decimal | null;
	currentGrossValue: Decimal;
	totalTaxAlreadyPaid: Decimal;
	unrealizedGain: Decimal;
	unrealizedGainPercent: Decimal | null;
	estimatedIr: Decimal;
	currentNetValue: Decimal;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
	lots: EvaluatedFundLot[];
}

/**
 * Evaluate a Renda Variável position (FII, ETF, Ação) as of `asOfDate` using
 * Receita Federal Preço Médio Ponderado and the latest market quote (falling back
 * to cost basis when unquoted).
 */
export function evaluateVariableIncomePosition(params: {
	taxRegime: TaxRegime;
	transactions: readonly LedgerTransaction[];
	marketValuations?: readonly MarketValuationSnapshot[];
	asOfDate: string;
}): VariableIncomePositionSummary {
	const { taxRegime, transactions, marketValuations = [], asOfDate } = params;
	const ledger = replayWeightedAverageLedger(transactions, asOfDate);
	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const effectiveUnitPrice = latestSnapshot
		? adjustQuoteForSubsequentSplits(latestSnapshot, transactions, asOfDate)
		: null;

	let priceSource: PriceSource = 'CLOSED';
	let hasMarketValuation = false;
	let quoteDate: string | null = null;
	let currentUnitPrice: Decimal | null = null;
	let currentGrossValue = ZERO;

	if (ledger.openQuantity.gt(ZERO)) {
		if (effectiveUnitPrice && latestSnapshot) {
			priceSource = 'MARKET';
			hasMarketValuation = true;
			quoteDate = latestSnapshot.date;
			currentUnitPrice = effectiveUnitPrice;
			currentGrossValue = ledger.openQuantity.times(effectiveUnitPrice);
		} else {
			priceSource = 'COST_BASIS';
			currentUnitPrice = ledger.averageCost;
			currentGrossValue = ledger.remainingCostBasis;
		}
	}

	const firstBuyDate = findEarliestBuyDate(transactions, asOfDate) ?? asOfDate;
	const taxSummary = ledger.openQuantity.gt(ZERO)
		? estimatePositionTax(
				[
					{
						txId: 0,
						date: firstBuyDate,
						remainingCostBasis: ledger.remainingCostBasis,
						currentValue: currentGrossValue
					}
				],
				taxRegime,
				asOfDate
			)
		: null;

	const irRate = taxSummary?.lots[0]?.irRate ?? ZERO;
	const estimatedIr = taxSummary?.totalEstimatedIr ?? ZERO;
	const currentNetValue = currentGrossValue.minus(estimatedIr);
	const unrealizedGain = currentGrossValue.minus(ledger.remainingCostBasis);
	const unrealizedGainPercent = ledger.remainingCostBasis.gt(ZERO)
		? unrealizedGain.div(ledger.remainingCostBasis)
		: null;

	const returnedCash = ledger.totalCashReceivedNet.plus(ledger.totalSalesNet);
	const totalReturnGross = currentGrossValue.plus(returnedCash).minus(ledger.totalInvested);
	const totalReturnNet = currentNetValue.plus(returnedCash).minus(ledger.totalInvested);
	const { xirrGross, xirrNet } = computeAssetXirr(
		transactions,
		asOfDate,
		currentGrossValue,
		currentNetValue,
		estimatedIr
	);

	return {
		asOfDate,
		taxRegime,
		ledger,
		priceSource,
		hasMarketValuation,
		quoteDate,
		currentUnitPrice,
		currentGrossValue,
		unrealizedGain,
		unrealizedGainPercent,
		irRate,
		estimatedIr,
		currentNetValue,
		totalReturnGross,
		totalReturnPercentGross: ledger.totalInvested.gt(ZERO)
			? totalReturnGross.div(ledger.totalInvested)
			: null,
		totalReturnNet,
		totalReturnPercentNet: ledger.totalInvested.gt(ZERO)
			? totalReturnNet.div(ledger.totalInvested)
			: null,
		xirrGross,
		xirrNet
	};
}

/**
 * Evaluate a Fundo de Investimento position as of `asOfDate` using LOT_FIFO
 * accounting, regressive IR per open lot (crediting prepaid come-cotas), and the
 * latest quota valuation (falling back to cost basis when unquoted).
 */
export function evaluateFundPosition(params: {
	taxRegime: TaxRegime;
	transactions: readonly LedgerTransaction[];
	marketValuations?: readonly MarketValuationSnapshot[];
	asOfDate: string;
}): FundPositionSummary {
	const { taxRegime, transactions, marketValuations = [], asOfDate } = params;
	const ledger = replayLotFifoLedger(transactions, asOfDate);
	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const snapshotPrice = latestSnapshot ? d(latestSnapshot.unitPrice) : null;

	let priceSource: PriceSource = 'CLOSED';
	let hasMarketValuation = false;
	let quoteDate: string | null = null;
	let currentUnitPrice: Decimal | null = null;

	if (ledger.openQuantity.gt(ZERO)) {
		if (snapshotPrice && latestSnapshot) {
			priceSource = 'MARKET';
			hasMarketValuation = true;
			quoteDate = latestSnapshot.date;
			currentUnitPrice = snapshotPrice;
		} else {
			priceSource = 'COST_BASIS';
			currentUnitPrice = ledger.remainingCostBasis.div(ledger.openQuantity);
		}
	}

	const lotGrossByTxId = new Map<number, Decimal>();
	for (const lot of ledger.openLots) {
		const lotValue = snapshotPrice ? lot.quantity.times(snapshotPrice) : lot.costBasis;
		lotGrossByTxId.set(lot.txId, lotValue);
	}

	const taxSummary = estimatePositionTax(
		ledger.openLots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			remainingCostBasis: lot.costBasis,
			currentValue: lotGrossByTxId.get(lot.txId) ?? ZERO,
			taxAlreadyPaid: lot.taxAlreadyPaid
		})),
		taxRegime,
		asOfDate
	);
	const taxByTxId = new Map(taxSummary.lots.map((entry) => [entry.txId, entry]));

	const lots: EvaluatedFundLot[] = ledger.openLots.map((lot) => {
		const currentValue = lotGrossByTxId.get(lot.txId) ?? ZERO;
		const lotTax = taxByTxId.get(lot.txId)!;
		return {
			txId: lot.txId,
			date: lot.date,
			quantity: lot.quantity,
			costBasis: lot.costBasis,
			unitCost: lot.unitCost,
			taxAlreadyPaid: lot.taxAlreadyPaid,
			daysHeld: lotTax.daysHeld,
			irRate: lotTax.irRate,
			currentValue,
			unrealizedGain: currentValue.minus(lot.costBasis),
			estimatedIr: lotTax.estimatedIr,
			netValue: lotTax.netValue
		};
	});

	const currentGrossValue = lots.reduce((acc, lot) => acc.plus(lot.currentValue), ZERO);
	const totalTaxAlreadyPaid = lots.reduce((acc, lot) => acc.plus(lot.taxAlreadyPaid), ZERO);
	const estimatedIr = taxSummary.totalEstimatedIr;
	const currentNetValue = taxSummary.totalNetValue;
	const unrealizedGain = currentGrossValue.minus(ledger.remainingCostBasis);
	const unrealizedGainPercent = ledger.remainingCostBasis.gt(ZERO)
		? unrealizedGain.div(ledger.remainingCostBasis)
		: null;

	const returnedCash = ledger.totalCashReceivedNet.plus(ledger.totalSalesNet);
	const totalReturnGross = currentGrossValue.plus(returnedCash).minus(ledger.totalInvested);
	const totalReturnNet = currentNetValue.plus(returnedCash).minus(ledger.totalInvested);
	const { xirrGross, xirrNet } = computeAssetXirr(
		transactions,
		asOfDate,
		currentGrossValue,
		currentNetValue,
		estimatedIr
	);

	return {
		asOfDate,
		taxRegime,
		ledger,
		priceSource,
		hasMarketValuation,
		quoteDate,
		currentUnitPrice,
		currentGrossValue,
		totalTaxAlreadyPaid,
		unrealizedGain,
		unrealizedGainPercent,
		estimatedIr,
		currentNetValue,
		totalReturnGross,
		totalReturnPercentGross: ledger.totalInvested.gt(ZERO)
			? totalReturnGross.div(ledger.totalInvested)
			: null,
		totalReturnNet,
		totalReturnPercentNet: ledger.totalInvested.gt(ZERO)
			? totalReturnNet.div(ledger.totalInvested)
			: null,
		xirrGross,
		xirrNet,
		lots
	};
}

/**
 * Find the most recent market valuation on or before `asOfDate`.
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
 * Adjust a pre-split quote by any SPLIT events occurring strictly after `snapshot.date`
 * and on or before `asOfDate` so split-adjusted quantities match quote scale.
 */
function adjustQuoteForSubsequentSplits(
	snapshot: MarketValuationSnapshot,
	transactions: readonly LedgerTransaction[],
	asOfDate: string
): Decimal {
	let cumulativeSplit = ONE;
	for (const tx of transactions) {
		if (tx.type !== 'SPLIT') continue;
		if (tx.date > snapshot.date && tx.date <= asOfDate && tx.splitRatio) {
			cumulativeSplit = cumulativeSplit.times(d(tx.splitRatio));
		}
	}
	return d(snapshot.unitPrice).div(cumulativeSplit);
}

/**
 * Find the earliest BUY transaction date on or before `asOfDate`.
 */
function findEarliestBuyDate(
	transactions: readonly LedgerTransaction[],
	asOfDate: string
): string | null {
	let earliest: string | null = null;
	for (const tx of transactions) {
		if (tx.type !== 'BUY' || tx.date > asOfDate) continue;
		if (!earliest || tx.date < earliest) earliest = tx.date;
	}
	return earliest;
}

/**
 * Compute gross and net XIRR for an asset position.
 */
function computeAssetXirr(
	transactions: readonly LedgerTransaction[],
	asOfDate: string,
	grossValue: Decimal,
	netValue: Decimal,
	estimatedIr: Decimal
): { xirrGross: Decimal | null; xirrNet: Decimal | null } {
	const xirrGross = calculateXirr(buildLedgerCashFlows(transactions, asOfDate, grossValue));
	const xirrNet = estimatedIr.isZero()
		? xirrGross
		: calculateXirr(buildLedgerCashFlows(transactions, asOfDate, netValue));
	return { xirrGross, xirrNet };
}
