/**
 * Position evaluation engine for Renda Variável (FII, ETF, Ação) using
 * Receita Federal Preço Médio Ponderado.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import { d, ONE, ZERO } from '../decimal';
import {
	type LedgerTransaction,
	replayWeightedAverageLedger,
	type WeightedAverageResult
} from '../ledger';
import { estimatePositionTax } from '../tax';
import {
	findLatestValuationOnOrBefore,
	type MarketValuationSnapshot,
	type PriceSource
} from '../valuation';
import { buildLedgerCashFlows, calculateXirr } from '../xirr';

export interface VariableIncomePositionSummary {
	asOfDate: string;
	taxRegime: TaxRegime;
	ledger: WeightedAverageResult;
	averageCost: Decimal;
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
		averageCost: ledger.averageCost,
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
 * Compute gross and net XIRR for a Renda Variável position.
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
