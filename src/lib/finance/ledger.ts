import Decimal from 'decimal.js';
import type { TransactionType } from '#lib/server/db/schema';
import { d, dOrZero, maxZero, ZERO, type DecimalInput } from './decimal';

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
	brokerId?: number | null;
}

export interface OpenLot {
	txId: number;
	date: string;
	brokerId: number | null;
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
	totalAmortizationsGross: Decimal;
	totalAmortizationsNet: Decimal;
	totalCashReceivedNet: Decimal;
	totalTaxPaid: Decimal;
	totalFees: Decimal;
	realizedGainGross: Decimal;
}

interface LedgerAccumulator {
	openLots: OpenLot[];
	totalInvested: Decimal;
	totalSalesGross: Decimal;
	totalSalesNet: Decimal;
	totalCouponsGross: Decimal;
	totalCouponsNet: Decimal;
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
	openLots: readonly Pick<OpenLot, 'quantity'>[]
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
 * returning the total allocated cost basis of the disposed quantity.
 */
function consumeLotsFifo(openLots: OpenLot[], quantityToDispose: Decimal): Decimal {
	let remainingToSell = quantityToDispose;
	let allocatedCost = ZERO;

	while (remainingToSell.gt(ZERO)) {
		const lot = openLots[0];
		if (!lot) {
			throw new Error(
				`Insufficient open quantity for disposal: short by ${remainingToSell.toFixed()}`
			);
		}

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
		brokerId: tx.brokerId ?? null,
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
 * Replay a Renda Fixa transaction ledger using LOT_FIFO accounting.
 * Supports BUY, SELL, MATURITY, AMORTIZATION, and COUPON events.
 */
export function replayLotFifoLedger(
	transactions: readonly LedgerTransaction[],
	asOfDate?: string
): LotFifoResult {
	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	const acc: LedgerAccumulator = {
		openLots: [],
		totalInvested: ZERO,
		totalSalesGross: ZERO,
		totalSalesNet: ZERO,
		totalCouponsGross: ZERO,
		totalCouponsNet: ZERO,
		totalAmortizationsGross: ZERO,
		totalAmortizationsNet: ZERO,
		totalTaxPaid: ZERO,
		totalFees: ZERO,
		realizedGainGross: ZERO
	};

	for (const tx of sorted) {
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
			default:
				throw new Error(`Unsupported transaction type for LOT_FIFO ledger: ${tx.type}`);
		}
	}

	const openQuantity = acc.openLots.reduce((total, lot) => total.plus(lot.quantity), ZERO);
	const remainingCostBasis = acc.openLots.reduce((total, lot) => total.plus(lot.costBasis), ZERO);

	return {
		...acc,
		openQuantity,
		remainingCostBasis,
		totalCashReceivedNet: acc.totalCouponsNet.plus(acc.totalAmortizationsNet)
	};
}
