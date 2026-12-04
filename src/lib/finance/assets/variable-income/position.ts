/**
 * Position evaluation engine for Renda Variável (FII, ETF, Ação) using
 * Receita Federal Preço Médio Ponderado.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date.ts';
import { ZERO } from '../../decimal';
import { computePositionReturns } from '../../returns';
import { estimatePositionTax } from '../../tax';
import type { LedgerTransaction } from '../../transactions';
import {
	adjustQuoteForSubsequentSplits,
	findLatestValuationOnOrBefore,
	type MarketValuationSnapshot,
	type PriceSource
} from '../../valuation';
import { calculateGrossAndNetXirr } from '../../xirr';
import {
	replayWeightedAverageLedger,
	type WeightedAverageResult
} from '../ledger/weighted-average';

export interface VariableIncomePositionSummary {
	asOfDate: IsoDate;
	taxRegime: TaxRegime;
	ledger: WeightedAverageResult;
	averageCost: Decimal;
	priceSource: PriceSource;
	hasMarketValuation: boolean;
	quoteDate: IsoDate | null;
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
	firstBuyDate: IsoDate | null;
	daysHeld: number | null;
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
	asOfDate: IsoDate;
}): VariableIncomePositionSummary {
	const { taxRegime, transactions, marketValuations = [], asOfDate } = params;
	const ledger = replayWeightedAverageLedger(transactions, asOfDate);
	const latestSnapshot = findLatestValuationOnOrBefore(marketValuations, asOfDate);
	const effectiveUnitPrice = latestSnapshot
		? adjustQuoteForSubsequentSplits(latestSnapshot, transactions, asOfDate)
		: null;

	let priceSource: PriceSource = 'CLOSED';
	let hasMarketValuation = false;
	let quoteDate: IsoDate | null = null;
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

	const earliestBuyDate = findEarliestBuyDate(transactions, asOfDate);
	const firstBuyDate = earliestBuyDate ?? asOfDate;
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

	const returns = computePositionReturns(currentGrossValue, currentNetValue, ledger);
	const { xirrGross, xirrNet } = calculateGrossAndNetXirr(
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
		totalReturnGross: returns.totalReturn,
		totalReturnPercentGross: returns.totalReturnPercent,
		totalReturnNet: returns.netTotalReturn,
		totalReturnPercentNet: returns.netTotalReturnPercent,
		xirrGross,
		xirrNet,
		firstBuyDate: ledger.openQuantity.gt(ZERO) ? earliestBuyDate : null,
		daysHeld: taxSummary?.lots[0]?.daysHeld ?? null
	};
}

/**
 * Find the earliest BUY transaction date on or before `asOfDate`.
 */
function findEarliestBuyDate(
	transactions: readonly LedgerTransaction[],
	asOfDate: IsoDate
): IsoDate | null {
	let earliest: IsoDate | null = null;
	for (const tx of transactions) {
		if (tx.type !== 'BUY' || tx.date > asOfDate) continue;
		if (!earliest || tx.date < earliest) earliest = tx.date;
	}
	return earliest;
}
