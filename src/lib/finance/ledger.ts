import type Decimal from 'decimal.js';
import type { TransactionType } from '#lib/server/db/schema';
import { d, type DecimalInput, dOrZero, maxZero, ZERO } from './decimal';

export interface LedgerTransaction {
	id: number;
	type: TransactionType;
	date: string; // YYYY-MM-DD
	quantity?: DecimalInput | null;
	unitPrice?: DecimalInput | null;
	grossAmount: DecimalInput;
	taxAmount?: DecimalInput | null;
	feeAmount?: DecimalInput | null;
	contractedRate?: DecimalInput | null;
	splitRatio?: DecimalInput | null;
}

export interface OpenLot {
	txId: number;
	date: string;
	contractedRate: Decimal | null;
	originalQuantity: Decimal;
	quantity: Decimal;
	originalCostBasis: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	taxAlreadyPaid: Decimal;
}

export interface LotFifoResult {
	openLots: OpenLot[];
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
	totalInvested: Decimal;
	totalSalesGross: Decimal;
	totalSalesNet: Decimal;
	totalCouponsGross: Decimal;
	totalCouponsNet: Decimal;
	totalDividendsGross: Decimal;
	totalDividendsNet: Decimal;
	totalJcpGross: Decimal;
	totalJcpNet: Decimal;
	totalAmortizationsGross: Decimal;
	totalAmortizationsNet: Decimal;
	totalCashReceivedNet: Decimal;
	totalTaxPaid: Decimal;
	totalFees: Decimal;
	realizedGainGross: Decimal;
}

export interface WeightedAverageResult {
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
	averageCost: Decimal;
	totalInvested: Decimal;
	totalSalesGross: Decimal;
	totalSalesNet: Decimal;
	totalDividendsGross: Decimal;
	totalDividendsNet: Decimal;
	totalJcpGross: Decimal;
	totalJcpNet: Decimal;
	totalAmortizationsGross: Decimal;
	totalAmortizationsNet: Decimal;
	totalCashReceivedNet: Decimal;
	totalTaxPaid: Decimal;
	totalFees: Decimal;
	realizedGainGross: Decimal;
}

export interface WeightedAverageSnapshot {
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
	averageCost: Decimal;
	firstBuyDate: string | null;
}

interface LedgerAccumulator {
	openLots: OpenLot[];
	totalInvested: Decimal;
	totalSalesGross: Decimal;
	totalSalesNet: Decimal;
	totalCouponsGross: Decimal;
	totalCouponsNet: Decimal;
	totalDividendsGross: Decimal;
	totalDividendsNet: Decimal;
	totalJcpGross: Decimal;
	totalJcpNet: Decimal;
	totalAmortizationsGross: Decimal;
	totalAmortizationsNet: Decimal;
	totalTaxPaid: Decimal;
	totalFees: Decimal;
	realizedGainGross: Decimal;
}

interface WeightedAccumulator {
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
	averageCost: Decimal;
	totalInvested: Decimal;
	totalSalesGross: Decimal;
	totalSalesNet: Decimal;
	totalDividendsGross: Decimal;
	totalDividendsNet: Decimal;
	totalJcpGross: Decimal;
	totalJcpNet: Decimal;
	totalAmortizationsGross: Decimal;
	totalAmortizationsNet: Decimal;
	totalTaxPaid: Decimal;
	totalFees: Decimal;
	realizedGainGross: Decimal;
}

/**
 * Deterministic same-day ordering so a BUY on the same date is processed
 * before income/amortization payouts, which in turn precede SELL/MATURITY.
 */
const SAME_DAY_TYPE_ORDER: Record<TransactionType, number> = {
	BUY: 0,
	SPLIT: 1,
	COUPON: 2,
	DIVIDEND: 2,
	JCP: 2,
	AMORTIZATION: 3,
	COME_COTAS: 4,
	SELL: 5,
	MATURITY: 6
};

/**
 * Replay a Renda Fixa or Fundo transaction ledger using LOT_FIFO accounting.
 * Supports BUY, SELL, MATURITY, AMORTIZATION, COUPON, DIVIDEND, JCP, and COME_COTAS.
 */
export function replayLotFifoLedger(
	transactions: readonly LedgerTransaction[],
	asOfDate?: string
): LotFifoResult {
	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	const acc = createLotFifoAccumulator();

	for (const tx of sorted) {
		applyLotFifoTransaction(acc, tx);
	}

	const openQuantity = acc.openLots.reduce((total, lot) => total.plus(lot.quantity), ZERO);
	const remainingCostBasis = acc.openLots.reduce((total, lot) => total.plus(lot.costBasis), ZERO);

	return {
		...acc,
		openQuantity,
		remainingCostBasis,
		totalCashReceivedNet: acc.totalCouponsNet
			.plus(acc.totalDividendsNet)
			.plus(acc.totalJcpNet)
			.plus(acc.totalAmortizationsNet)
	};
}

/**
 * Replay an Equity, FII, or ETF transaction ledger using Receita Federal
 * Preço Médio Ponderado (weighted average cost) accounting.
 * Supports BUY, SELL, AMORTIZATION, DIVIDEND, JCP, and SPLIT events.
 */
export function replayWeightedAverageLedger(
	transactions: readonly LedgerTransaction[],
	asOfDate?: string
): WeightedAverageResult {
	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	const acc = createWeightedAccumulator();

	for (const tx of sorted) {
		applyWeightedTransaction(acc, tx);
	}

	return {
		...acc,
		totalCashReceivedNet: acc.totalDividendsNet
			.plus(acc.totalJcpNet)
			.plus(acc.totalAmortizationsNet)
	};
}

/**
 * Sample open FIFO lots across an ascending array of ISO dates in a single pass.
 */
export function sampleLotFifoOpenLots(
	transactions: readonly LedgerTransaction[],
	dates: readonly string[]
): OpenLot[][] {
	if (dates.length === 0) return [];
	const sorted = sortTransactionsChronologically(transactions, dates[dates.length - 1]);
	const acc = createLotFifoAccumulator();
	const snapshots: OpenLot[][] = [];
	let txIdx = 0;

	for (const targetDate of dates) {
		while (txIdx < sorted.length && sorted[txIdx].date <= targetDate) {
			applyLotFifoTransaction(acc, sorted[txIdx]);
			txIdx += 1;
		}
		snapshots.push(acc.openLots.map((lot) => ({ ...lot })));
	}

	return snapshots;
}

/**
 * Sample weighted-average position state across an ascending array of ISO dates
 * in a single pass.
 */
export function sampleWeightedAverageStates(
	transactions: readonly LedgerTransaction[],
	dates: readonly string[]
): WeightedAverageSnapshot[] {
	if (dates.length === 0) return [];
	const sorted = sortTransactionsChronologically(transactions, dates[dates.length - 1]);
	const acc = createWeightedAccumulator();
	const snapshots: WeightedAverageSnapshot[] = [];
	let txIdx = 0;
	let firstBuyDate: string | null = null;

	for (const targetDate of dates) {
		while (txIdx < sorted.length && sorted[txIdx].date <= targetDate) {
			const tx = sorted[txIdx];
			if (tx.type === 'BUY' && firstBuyDate === null) {
				firstBuyDate = tx.date;
			}
			applyWeightedTransaction(acc, tx);
			txIdx += 1;
		}
		snapshots.push({
			openQuantity: acc.openQuantity,
			remainingCostBasis: acc.remainingCostBasis,
			averageCost: acc.averageCost,
			firstBuyDate
		});
	}

	return snapshots;
}

/**
 * Create a fresh LOT_FIFO ledger accumulator.
 */
function createLotFifoAccumulator(): LedgerAccumulator {
	return {
		openLots: [],
		totalInvested: ZERO,
		totalSalesGross: ZERO,
		totalSalesNet: ZERO,
		totalCouponsGross: ZERO,
		totalCouponsNet: ZERO,
		totalDividendsGross: ZERO,
		totalDividendsNet: ZERO,
		totalJcpGross: ZERO,
		totalJcpNet: ZERO,
		totalAmortizationsGross: ZERO,
		totalAmortizationsNet: ZERO,
		totalTaxPaid: ZERO,
		totalFees: ZERO,
		realizedGainGross: ZERO
	};
}

/**
 * Create a fresh WEIGHTED_AVERAGE ledger accumulator.
 */
function createWeightedAccumulator(): WeightedAccumulator {
	return {
		openQuantity: ZERO,
		remainingCostBasis: ZERO,
		averageCost: ZERO,
		totalInvested: ZERO,
		totalSalesGross: ZERO,
		totalSalesNet: ZERO,
		totalDividendsGross: ZERO,
		totalDividendsNet: ZERO,
		totalJcpGross: ZERO,
		totalJcpNet: ZERO,
		totalAmortizationsGross: ZERO,
		totalAmortizationsNet: ZERO,
		totalTaxPaid: ZERO,
		totalFees: ZERO,
		realizedGainGross: ZERO
	};
}

/**
 * Dispatch a single transaction into a LOT_FIFO ledger accumulator.
 */
function applyLotFifoTransaction(acc: LedgerAccumulator, tx: LedgerTransaction): void {
	const gross = d(tx.grossAmount);
	const tax = dOrZero(tx.taxAmount);
	const fee = dOrZero(tx.feeAmount);

	switch (tx.type) {
		case 'BUY':
			applyBuy(acc, tx, gross, fee);
			break;
		case 'SELL':
		case 'MATURITY':
			applyDisposal(acc, tx, gross, tax, fee);
			break;
		case 'AMORTIZATION':
			applyAmortization(acc, gross, tax, fee);
			break;
		case 'COUPON':
			applyCoupon(acc, gross, tax, fee);
			break;
		case 'DIVIDEND':
			applyDividendFifo(acc, gross, tax, fee);
			break;
		case 'JCP':
			applyJcpFifo(acc, gross, tax, fee);
			break;
		case 'COME_COTAS':
			applyComeCotas(acc, tx, tax);
			break;
		default:
			throw new Error(`Unsupported transaction type for LOT_FIFO ledger: ${tx.type}`);
	}
}

/**
 * Dispatch a single transaction into a WEIGHTED_AVERAGE ledger accumulator.
 */
function applyWeightedTransaction(acc: WeightedAccumulator, tx: LedgerTransaction): void {
	const gross = d(tx.grossAmount);
	const tax = dOrZero(tx.taxAmount);
	const fee = dOrZero(tx.feeAmount);

	switch (tx.type) {
		case 'BUY':
			applyWeightedBuy(acc, tx, gross, fee);
			break;
		case 'SELL':
			applyWeightedSell(acc, tx, gross, tax, fee);
			break;
		case 'AMORTIZATION':
			applyWeightedAmortization(acc, gross, tax, fee);
			break;
		case 'DIVIDEND':
			applyWeightedDividend(acc, gross, tax, fee);
			break;
		case 'JCP':
			applyWeightedJcp(acc, gross, tax, fee);
			break;
		case 'SPLIT':
			applyWeightedSplit(acc, tx);
			break;
		default:
			throw new Error(`Unsupported transaction type for WEIGHTED_AVERAGE ledger: ${tx.type}`);
	}
}

/**
 * Filter transactions up to asOfDate (inclusive) and sort chronologically
 * with deterministic same-day precedence and id tie-breaking.
 */
export function sortTransactionsChronologically<
	T extends Pick<LedgerTransaction, 'id' | 'type' | 'date'>
>(transactions: readonly T[], asOfDate?: string): T[] {
	const filtered = asOfDate ? transactions.filter((tx) => tx.date <= asOfDate) : [...transactions];

	return filtered.sort((a, b) => {
		if (a.date !== b.date) return a.date < b.date ? -1 : 1;
		const orderDiff = SAME_DAY_TYPE_ORDER[a.type] - SAME_DAY_TYPE_ORDER[b.type];
		if (orderDiff !== 0) return orderDiff;
		return a.id - b.id;
	});
}

/**
 * Resolve the quantity disposed by a SELL or MATURITY transaction.
 * MATURITY defaults to closing all remaining open quantity when omitted.
 */
export function resolveDisposalQuantity(
	tx: Pick<LedgerTransaction, 'id' | 'type' | 'quantity'>,
	openLots: ReadonlyArray<Pick<OpenLot, 'quantity'>>
): Decimal {
	const isImplicitFullMaturity =
		tx.type === 'MATURITY' && (tx.quantity === null || tx.quantity === undefined);

	const qty = isImplicitFullMaturity
		? openLots.reduce((acc, lot) => acc.plus(lot.quantity), ZERO)
		: dOrZero(tx.quantity);

	if (qty.lte(ZERO)) {
		throw new Error(`${tx.type} transaction #${tx.id} must have a positive quantity`);
	}
	return qty;
}

/**
 * Consume open lots in strict FIFO order for a SELL or MATURITY event,
 * returning the total allocated cost basis of the disposed quantity and scaling
 * down any prepaid come-cotas tax credit on partial lot consumption.
 */
function consumeLotsFifo(openLots: OpenLot[], quantityToDispose: Decimal): Decimal {
	let remainingToSell = quantityToDispose;
	let allocatedCost = ZERO;

	while (remainingToSell.gt(ZERO)) {
		if (openLots.length === 0) {
			throw new Error(
				`Insufficient open quantity for disposal: short by ${remainingToSell.toFixed()}`
			);
		}
		const lot = openLots[0];

		if (remainingToSell.gte(lot.quantity)) {
			// Consume entire lot without leaving rounding dust
			allocatedCost = allocatedCost.plus(lot.costBasis);
			remainingToSell = remainingToSell.minus(lot.quantity);
			openLots.shift();
		} else {
			const ratio = remainingToSell.div(lot.quantity);
			const sliceCost = lot.costBasis.times(ratio);
			allocatedCost = allocatedCost.plus(sliceCost);
			lot.quantity = lot.quantity.minus(remainingToSell);
			lot.costBasis = lot.costBasis.minus(sliceCost);
			lot.taxAlreadyPaid = lot.taxAlreadyPaid.minus(lot.taxAlreadyPaid.times(ratio));
			lot.unitCost = lot.costBasis.div(lot.quantity);
			remainingToSell = ZERO;
		}
	}

	return allocatedCost;
}

/**
 * Reduce remaining cost basis proportionally across all currently open lots
 * on an AMORTIZATION event, floored at zero. Returns the total cost basis
 * actually absorbed (any excess above this is realized capital gain).
 */
function amortizeOpenLotsCostBasis(openLots: OpenLot[], grossAmortization: Decimal): Decimal {
	const totalCostBasis = openLots.reduce((acc, lot) => acc.plus(lot.costBasis), ZERO);
	if (totalCostBasis.lte(ZERO) || grossAmortization.lte(ZERO)) {
		return ZERO;
	}

	if (grossAmortization.gte(totalCostBasis)) {
		for (const lot of openLots) {
			lot.costBasis = ZERO;
			lot.unitCost = ZERO;
		}
		return totalCostBasis;
	}

	for (const lot of openLots) {
		if (lot.costBasis.gt(ZERO)) {
			const share = lot.costBasis.div(totalCostBasis);
			lot.costBasis = maxZero(lot.costBasis.minus(grossAmortization.times(share)));
			lot.unitCost = lot.quantity.gt(ZERO) ? lot.costBasis.div(lot.quantity) : ZERO;
		}
	}

	return grossAmortization;
}

/**
 * Apply a BUY transaction by opening a new FIFO lot and adding to totalInvested.
 */
function applyBuy(
	acc: LedgerAccumulator,
	tx: LedgerTransaction,
	gross: Decimal,
	fee: Decimal
): void {
	const qty = dOrZero(tx.quantity);
	if (qty.lte(ZERO)) {
		throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
	}

	const costBasis = gross.plus(fee);
	acc.openLots.push({
		txId: tx.id,
		date: tx.date,
		contractedRate:
			tx.contractedRate !== null && tx.contractedRate !== undefined ? d(tx.contractedRate) : null,
		originalQuantity: qty,
		quantity: qty,
		originalCostBasis: costBasis,
		costBasis,
		unitCost: costBasis.div(qty),
		taxAlreadyPaid: ZERO
	});
	acc.totalInvested = acc.totalInvested.plus(costBasis);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a SELL or MATURITY transaction by consuming open lots in FIFO order
 * and recording realized proceeds and capital gain/loss.
 */
function applyDisposal(
	acc: LedgerAccumulator,
	tx: LedgerTransaction,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	const qty = resolveDisposalQuantity(tx, acc.openLots);
	const allocatedCost = consumeLotsFifo(acc.openLots, qty);
	const netProceeds = gross.minus(tax).minus(fee);

	acc.totalSalesGross = acc.totalSalesGross.plus(gross);
	acc.totalSalesNet = acc.totalSalesNet.plus(netProceeds);
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
	acc.realizedGainGross = acc.realizedGainGross.plus(gross.minus(fee).minus(allocatedCost));
}

/**
 * Apply an AMORTIZATION transaction by reducing open lot cost basis proportionally
 * and recording returned cash plus any excess over remaining cost basis as realized gain.
 */
function applyAmortization(
	acc: LedgerAccumulator,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	const costReduced = amortizeOpenLotsCostBasis(acc.openLots, gross);
	const excessGain = gross.minus(costReduced).minus(fee);

	acc.totalAmortizationsGross = acc.totalAmortizationsGross.plus(gross);
	acc.totalAmortizationsNet = acc.totalAmortizationsNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
	acc.realizedGainGross = acc.realizedGainGross.plus(excessGain);
}

/**
 * Apply a COUPON transaction by recording realized interest cash flow without
 * altering open lot quantities or cost basis.
 */
function applyCoupon(acc: LedgerAccumulator, gross: Decimal, tax: Decimal, fee: Decimal): void {
	acc.totalCouponsGross = acc.totalCouponsGross.plus(gross);
	acc.totalCouponsNet = acc.totalCouponsNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a DIVIDEND transaction to a LOT_FIFO ledger.
 */
function applyDividendFifo(
	acc: LedgerAccumulator,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	acc.totalDividendsGross = acc.totalDividendsGross.plus(gross);
	acc.totalDividendsNet = acc.totalDividendsNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a JCP transaction to a LOT_FIFO ledger.
 */
function applyJcpFifo(acc: LedgerAccumulator, gross: Decimal, tax: Decimal, fee: Decimal): void {
	acc.totalJcpGross = acc.totalJcpGross.plus(gross);
	acc.totalJcpNet = acc.totalJcpNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a COME_COTAS event on a Fund ledger: deducts quotas in FIFO order
 * while preserving original lot costBasis and crediting prepaid IR (`taxAlreadyPaid`).
 */
function applyComeCotas(acc: LedgerAccumulator, tx: LedgerTransaction, tax: Decimal): void {
	const qtyToDeduct = dOrZero(tx.quantity);
	if (qtyToDeduct.lte(ZERO)) {
		throw new Error(`COME_COTAS transaction #${tx.id} must have a positive quantity`);
	}
	if (tax.isNegative()) {
		throw new Error(`COME_COTAS transaction #${tx.id} cannot have negative tax`);
	}

	const totalOpenQty = acc.openLots.reduce((total, lot) => total.plus(lot.quantity), ZERO);
	if (qtyToDeduct.gt(totalOpenQty)) {
		throw new Error(
			`Insufficient open quantity for COME_COTAS: short by ${qtyToDeduct.minus(totalOpenQty).toFixed()}`
		);
	}

	let remaining = qtyToDeduct;
	let idx = 0;
	while (remaining.gt(ZERO) && idx < acc.openLots.length) {
		const lot = acc.openLots[idx];
		if (remaining.gte(lot.quantity)) {
			remaining = remaining.minus(lot.quantity);
			acc.openLots.splice(idx, 1);
		} else {
			const taxSlice = tax.times(remaining.div(qtyToDeduct));
			lot.quantity = lot.quantity.minus(remaining);
			lot.unitCost = lot.costBasis.div(lot.quantity);
			lot.taxAlreadyPaid = lot.taxAlreadyPaid.plus(taxSlice);
			remaining = ZERO;
			idx += 1;
		}
	}

	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
}

/**
 * Apply a BUY event to a WEIGHTED_AVERAGE ledger, adding gross + fees to cost basis
 * and recalculating average cost per share/quota.
 */
function applyWeightedBuy(
	acc: WeightedAccumulator,
	tx: LedgerTransaction,
	gross: Decimal,
	fee: Decimal
): void {
	const qty = dOrZero(tx.quantity);
	if (qty.lte(ZERO)) {
		throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
	}

	const cost = gross.plus(fee);
	acc.openQuantity = acc.openQuantity.plus(qty);
	acc.remainingCostBasis = acc.remainingCostBasis.plus(cost);
	acc.averageCost = acc.remainingCostBasis.div(acc.openQuantity);
	acc.totalInvested = acc.totalInvested.plus(cost);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a SELL event to a WEIGHTED_AVERAGE ledger, keeping average cost unchanged
 * for remaining units and recording realized capital gain/loss.
 */
function applyWeightedSell(
	acc: WeightedAccumulator,
	tx: LedgerTransaction,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	const qty = dOrZero(tx.quantity);
	if (qty.lte(ZERO)) {
		throw new Error(`SELL transaction #${tx.id} must have a positive quantity`);
	}
	if (qty.gt(acc.openQuantity)) {
		throw new Error(
			`Insufficient open quantity for disposal: short by ${qty.minus(acc.openQuantity).toFixed()}`
		);
	}

	let allocatedCost: Decimal;
	if (qty.eq(acc.openQuantity)) {
		allocatedCost = acc.remainingCostBasis;
		acc.openQuantity = ZERO;
		acc.remainingCostBasis = ZERO;
		acc.averageCost = ZERO;
	} else {
		const ratio = qty.div(acc.openQuantity);
		allocatedCost = acc.remainingCostBasis.times(ratio);
		acc.openQuantity = acc.openQuantity.minus(qty);
		acc.remainingCostBasis = maxZero(acc.remainingCostBasis.minus(allocatedCost));
		acc.averageCost = acc.remainingCostBasis.div(acc.openQuantity);
	}

	acc.totalSalesGross = acc.totalSalesGross.plus(gross);
	acc.totalSalesNet = acc.totalSalesNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
	acc.realizedGainGross = acc.realizedGainGross.plus(gross.minus(fee).minus(allocatedCost));
}

/**
 * Apply an AMORTIZATION event to a WEIGHTED_AVERAGE ledger (e.g., FII principal return),
 * reducing remaining cost basis and average cost floored at zero.
 */
function applyWeightedAmortization(
	acc: WeightedAccumulator,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	const costReduced = gross.gte(acc.remainingCostBasis) ? acc.remainingCostBasis : gross;
	acc.remainingCostBasis = maxZero(acc.remainingCostBasis.minus(gross));
	acc.averageCost = acc.openQuantity.gt(ZERO) ? acc.remainingCostBasis.div(acc.openQuantity) : ZERO;

	acc.totalAmortizationsGross = acc.totalAmortizationsGross.plus(gross);
	acc.totalAmortizationsNet = acc.totalAmortizationsNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
	acc.realizedGainGross = acc.realizedGainGross.plus(gross.minus(costReduced).minus(fee));
}

/**
 * Apply a DIVIDEND event to a WEIGHTED_AVERAGE ledger.
 */
function applyWeightedDividend(
	acc: WeightedAccumulator,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	acc.totalDividendsGross = acc.totalDividendsGross.plus(gross);
	acc.totalDividendsNet = acc.totalDividendsNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a JCP (Juros sobre Capital Próprio) event to a WEIGHTED_AVERAGE ledger.
 */
function applyWeightedJcp(
	acc: WeightedAccumulator,
	gross: Decimal,
	tax: Decimal,
	fee: Decimal
): void {
	acc.totalJcpGross = acc.totalJcpGross.plus(gross);
	acc.totalJcpNet = acc.totalJcpNet.plus(gross.minus(tax).minus(fee));
	acc.totalTaxPaid = acc.totalTaxPaid.plus(tax);
	acc.totalFees = acc.totalFees.plus(fee);
}

/**
 * Apply a SPLIT (desdobramento or grupamento) event to a WEIGHTED_AVERAGE ledger,
 * scaling openQuantity by `splitRatio` while preserving total remainingCostBasis.
 */
function applyWeightedSplit(acc: WeightedAccumulator, tx: LedgerTransaction): void {
	const ratio = dOrZero(tx.splitRatio);
	if (ratio.lte(ZERO)) {
		throw new Error(`SPLIT transaction #${tx.id} must have a positive split ratio`);
	}
	if (acc.openQuantity.gt(ZERO)) {
		acc.openQuantity = acc.openQuantity.times(ratio);
		acc.averageCost = acc.remainingCostBasis.div(acc.openQuantity);
	}
}
