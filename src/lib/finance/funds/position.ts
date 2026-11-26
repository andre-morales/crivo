/**
 * Position evaluation engine for Fundos de Investimento using LOT_FIFO accounting,
 * regressive IR per open lot, and prepaid come-cotas tax credits.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import { d, ZERO } from '../decimal';
import { type LedgerTransaction, type LotFifoResult, replayLotFifoLedger } from '../ledger';
import { estimatePositionTax } from '../tax';
import {
	findLatestValuationOnOrBefore,
	type MarketValuationSnapshot,
	type PriceSource
} from '../valuation';
import { buildLedgerCashFlows, calculateXirr } from '../xirr';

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
	averageCost: Decimal;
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
	const averageCost = ledger.openQuantity.gt(ZERO)
		? ledger.remainingCostBasis.div(ledger.openQuantity)
		: ZERO;
	const { xirrGross, xirrNet } = computeFundXirr(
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
		averageCost,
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
 * Compute gross and net XIRR for a Fund position.
 */
function computeFundXirr(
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
