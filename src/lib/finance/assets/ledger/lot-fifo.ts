import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { maxZero, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import {
	BaseAccount,
	type LedgerTotals,
	type OpenLot,
	replayAccount,
	resolveDisposalQuantity
} from './core';

/**
 * Finalized LOT_FIFO ledger replay result for Renda Fixa and Fundos.
 */
export interface LotFifoResult extends LedgerTotals {
	openLots: OpenLot[];
	totalCouponsGross: Decimal;
	totalCouponsNet: Decimal;
}

/**
 * Replay a Renda Fixa or Fundo transaction ledger using LOT_FIFO accounting.
 * Supports BUY, SELL, MATURITY, AMORTIZATION, COUPON, DIVIDEND, JCP, and COME_COTAS.
 */
export function replayLotFifoLedger(
	transactions: readonly LedgerTransaction[],
	asOfDate?: IsoDate
): LotFifoResult {
	return replayAccount(new LotFifoAccount(), transactions, asOfDate).toResult();
}

/**
 * Stateful LOT_FIFO ledger account for Renda Fixa and Fundos.
 */
export class LotFifoAccount extends BaseAccount<OpenLot[]> {
	private readonly openLots: OpenLot[] = [];
	private totalCouponsGross = ZERO;
	private totalCouponsNet = ZERO;

	/**
	 * Apply a single chronological transaction to this LOT_FIFO account.
	 */
	public apply(tx: LedgerTransaction): void {
		const gross = tx.grossAmount;
		const tax = tx.taxAmount ?? ZERO;
		const fee = tx.feeAmount ?? ZERO;

		switch (tx.type) {
			case 'BUY':
				this.applyBuy(tx, gross, fee);
				break;
			case 'SELL':
			case 'MATURITY':
				this.applyDisposal(tx, gross, tax, fee);
				break;
			case 'AMORTIZATION':
				this.applyAmortization(gross, tax, fee);
				break;
			case 'COUPON':
				this.applyCoupon(gross, tax, fee);
				break;
			case 'DIVIDEND':
				this.applyDividend(gross, tax, fee);
				break;
			case 'JCP':
				this.applyJcp(gross, tax, fee);
				break;
			case 'COME_COTAS':
				this.applyComeCotas(tx, tax);
				break;
			default:
				throw new Error(`Unsupported transaction type for LOT_FIFO ledger: ${tx.type}`);
		}
	}

	/**
	 * Return shallow-cloned open lots so subsequent mutations do not alter prior snapshots.
	 */
	public snapshot(): OpenLot[] {
		return this.openLots.map((lot) => ({ ...lot }));
	}

	/**
	 * Finalize the replayed LOT_FIFO ledger into a `LotFifoResult`.
	 */
	public toResult(): LotFifoResult {
		const openQuantity = this.openLots.reduce((total, lot) => total.plus(lot.quantity), ZERO);
		const remainingCostBasis = this.openLots.reduce(
			(total, lot) => total.plus(lot.costBasis),
			ZERO
		);

		return {
			openLots: this.openLots,
			...this.buildBaseTotals(openQuantity, remainingCostBasis, this.totalCouponsNet),
			totalCouponsGross: this.totalCouponsGross,
			totalCouponsNet: this.totalCouponsNet
		};
	}

	/**
	 * Apply a BUY transaction by opening a new FIFO lot and adding to totalInvested.
	 */
	private applyBuy(tx: LedgerTransaction, gross: Decimal, fee: Decimal): void {
		const qty = tx.quantity ?? ZERO;
		if (qty.lte(ZERO)) {
			throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
		}

		const costBasis = gross.plus(fee);
		this.openLots.push({
			txId: tx.id,
			date: tx.date,
			contractedRate: tx.contractedRate ?? null,
			originalQuantity: qty,
			quantity: qty,
			originalCostBasis: costBasis,
			costBasis,
			unitCost: costBasis.div(qty),
			taxAlreadyPaid: ZERO
		});
		this.recordBuy(costBasis, fee);
	}

	/**
	 * Apply a SELL or MATURITY transaction by consuming open lots in FIFO order
	 * and recording realized proceeds and capital gain/loss.
	 */
	private applyDisposal(tx: LedgerTransaction, gross: Decimal, tax: Decimal, fee: Decimal): void {
		const qty = resolveDisposalQuantity(tx, this.openLots);
		const allocatedCost = consumeLotsFifo(this.openLots, qty);
		this.recordDisposal(gross, tax, fee, allocatedCost);
	}

	/**
	 * Apply an AMORTIZATION transaction by reducing open lot cost basis proportionally
	 * and recording returned cash plus any excess over remaining cost basis as realized gain.
	 */
	private applyAmortization(gross: Decimal, tax: Decimal, fee: Decimal): void {
		const costReduced = amortizeOpenLotsCostBasis(this.openLots, gross);
		this.recordAmortization(gross, tax, fee, costReduced);
	}

	/**
	 * Apply a COUPON transaction by recording realized interest cash flow without
	 * altering open lot quantities or cost basis.
	 */
	private applyCoupon(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalCouponsGross = this.totalCouponsGross.plus(gross);
		this.totalCouponsNet = this.totalCouponsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a COME_COTAS event on a Fund ledger: deducts quotas in FIFO order
	 * while preserving original lot costBasis and crediting prepaid IR (`taxAlreadyPaid`).
	 */
	private applyComeCotas(tx: LedgerTransaction, tax: Decimal): void {
		const qtyToDeduct = tx.quantity ?? ZERO;
		if (qtyToDeduct.lte(ZERO)) {
			throw new Error(`COME_COTAS transaction #${tx.id} must have a positive quantity`);
		}
		if (tax.isNegative()) {
			throw new Error(`COME_COTAS transaction #${tx.id} cannot have negative tax`);
		}

		const totalOpenQty = this.openLots.reduce((total, lot) => total.plus(lot.quantity), ZERO);
		if (qtyToDeduct.gt(totalOpenQty)) {
			throw new Error(
				`Insufficient open quantity for COME_COTAS: short by ${qtyToDeduct.minus(totalOpenQty).toFixed()}`
			);
		}

		let remaining = qtyToDeduct;
		let idx = 0;
		while (remaining.gt(ZERO) && idx < this.openLots.length) {
			const lot = this.openLots[idx];
			if (remaining.gte(lot.quantity)) {
				remaining = remaining.minus(lot.quantity);
				this.openLots.splice(idx, 1);
			} else {
				const taxSlice = tax.times(remaining.div(qtyToDeduct));
				lot.quantity = lot.quantity.minus(remaining);
				lot.unitCost = lot.costBasis.div(lot.quantity);
				lot.taxAlreadyPaid = lot.taxAlreadyPaid.plus(taxSlice);
				remaining = ZERO;
				idx += 1;
			}
		}

		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
	}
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
