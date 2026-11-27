import type Decimal from 'decimal.js';
import { d, dOrZero, maxZero, ZERO } from '../decimal';
import {
	type LedgerTransaction,
	type OpenLot,
	type ReplayableAccount,
	resolveDisposalQuantity,
	sampleAccountSnapshots,
	sortTransactionsChronologically
} from './core';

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

/**
 * Replay a Renda Fixa or Fundo transaction ledger using LOT_FIFO accounting.
 * Supports BUY, SELL, MATURITY, AMORTIZATION, COUPON, DIVIDEND, JCP, and COME_COTAS.
 */
export function replayLotFifoLedger(
	transactions: readonly LedgerTransaction[],
	asOfDate?: string
): LotFifoResult {
	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	const account = new LotFifoAccount();

	for (const tx of sorted) {
		account.apply(tx);
	}

	return account.toResult();
}

/**
 * Sample open FIFO lots across an ascending array of ISO dates in a single pass.
 */
export function sampleLotFifoOpenLots(
	transactions: readonly LedgerTransaction[],
	dates: readonly string[]
): OpenLot[][] {
	return sampleAccountSnapshots(transactions, dates, new LotFifoAccount());
}

/**
 * Stateful LOT_FIFO ledger account for Renda Fixa and Fundos.
 */
class LotFifoAccount implements ReplayableAccount<OpenLot[]> {
	private readonly openLots: OpenLot[] = [];
	private totalInvested = ZERO;
	private totalSalesGross = ZERO;
	private totalSalesNet = ZERO;
	private totalCouponsGross = ZERO;
	private totalCouponsNet = ZERO;
	private totalDividendsGross = ZERO;
	private totalDividendsNet = ZERO;
	private totalJcpGross = ZERO;
	private totalJcpNet = ZERO;
	private totalAmortizationsGross = ZERO;
	private totalAmortizationsNet = ZERO;
	private totalTaxPaid = ZERO;
	private totalFees = ZERO;
	private realizedGainGross = ZERO;

	/**
	 * Apply a single chronological transaction to this LOT_FIFO account.
	 */
	public apply(tx: LedgerTransaction): void {
		const gross = d(tx.grossAmount);
		const tax = dOrZero(tx.taxAmount);
		const fee = dOrZero(tx.feeAmount);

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
			openQuantity,
			remainingCostBasis,
			totalInvested: this.totalInvested,
			totalSalesGross: this.totalSalesGross,
			totalSalesNet: this.totalSalesNet,
			totalCouponsGross: this.totalCouponsGross,
			totalCouponsNet: this.totalCouponsNet,
			totalDividendsGross: this.totalDividendsGross,
			totalDividendsNet: this.totalDividendsNet,
			totalJcpGross: this.totalJcpGross,
			totalJcpNet: this.totalJcpNet,
			totalAmortizationsGross: this.totalAmortizationsGross,
			totalAmortizationsNet: this.totalAmortizationsNet,
			totalCashReceivedNet: this.totalCouponsNet
				.plus(this.totalDividendsNet)
				.plus(this.totalJcpNet)
				.plus(this.totalAmortizationsNet),
			totalTaxPaid: this.totalTaxPaid,
			totalFees: this.totalFees,
			realizedGainGross: this.realizedGainGross
		};
	}

	/**
	 * Apply a BUY transaction by opening a new FIFO lot and adding to totalInvested.
	 */
	private applyBuy(tx: LedgerTransaction, gross: Decimal, fee: Decimal): void {
		const qty = dOrZero(tx.quantity);
		if (qty.lte(ZERO)) {
			throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
		}

		const costBasis = gross.plus(fee);
		this.openLots.push({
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
		this.totalInvested = this.totalInvested.plus(costBasis);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a SELL or MATURITY transaction by consuming open lots in FIFO order
	 * and recording realized proceeds and capital gain/loss.
	 */
	private applyDisposal(tx: LedgerTransaction, gross: Decimal, tax: Decimal, fee: Decimal): void {
		const qty = resolveDisposalQuantity(tx, this.openLots);
		const allocatedCost = consumeLotsFifo(this.openLots, qty);
		const netProceeds = gross.minus(tax).minus(fee);

		this.totalSalesGross = this.totalSalesGross.plus(gross);
		this.totalSalesNet = this.totalSalesNet.plus(netProceeds);
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(gross.minus(fee).minus(allocatedCost));
	}

	/**
	 * Apply an AMORTIZATION transaction by reducing open lot cost basis proportionally
	 * and recording returned cash plus any excess over remaining cost basis as realized gain.
	 */
	private applyAmortization(gross: Decimal, tax: Decimal, fee: Decimal): void {
		const costReduced = amortizeOpenLotsCostBasis(this.openLots, gross);
		const excessGain = gross.minus(costReduced).minus(fee);

		this.totalAmortizationsGross = this.totalAmortizationsGross.plus(gross);
		this.totalAmortizationsNet = this.totalAmortizationsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(excessGain);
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
	 * Apply a DIVIDEND transaction to this LOT_FIFO account.
	 */
	private applyDividend(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalDividendsGross = this.totalDividendsGross.plus(gross);
		this.totalDividendsNet = this.totalDividendsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a JCP transaction to this LOT_FIFO account.
	 */
	private applyJcp(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalJcpGross = this.totalJcpGross.plus(gross);
		this.totalJcpNet = this.totalJcpNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a COME_COTAS event on a Fund ledger: deducts quotas in FIFO order
	 * while preserving original lot costBasis and crediting prepaid IR (`taxAlreadyPaid`).
	 */
	private applyComeCotas(tx: LedgerTransaction, tax: Decimal): void {
		const qtyToDeduct = dOrZero(tx.quantity);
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
