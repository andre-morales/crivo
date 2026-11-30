import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { d, dOrZero, maxZero, ZERO } from '../decimal';
import {
	type LedgerTransaction,
	type ReplayableAccount,
	sampleAccountSnapshots,
	sortTransactionsChronologically
} from './core';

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

interface WeightedAverageSnapshot {
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
	averageCost: Decimal;
	firstBuyDate: IsoDate | null;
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
	const account = new WeightedAverageAccount();

	for (const tx of sorted) {
		account.apply(tx);
	}

	return account.toResult();
}

/**
 * Sample weighted-average position state across an ascending array of ISO dates
 * in a single pass.
 */
export function sampleWeightedAverageStates(
	transactions: readonly LedgerTransaction[],
	dates: readonly string[]
): WeightedAverageSnapshot[] {
	return sampleAccountSnapshots(transactions, dates, new WeightedAverageAccount());
}

/**
 * Stateful Preço Médio Ponderado (weighted average cost) account for Ações, FIIs, and ETFs.
 */
class WeightedAverageAccount implements ReplayableAccount<WeightedAverageSnapshot> {
	private openQuantity = ZERO;
	private remainingCostBasis = ZERO;
	private averageCost = ZERO;
	private totalInvested = ZERO;
	private totalSalesGross = ZERO;
	private totalSalesNet = ZERO;
	private totalDividendsGross = ZERO;
	private totalDividendsNet = ZERO;
	private totalJcpGross = ZERO;
	private totalJcpNet = ZERO;
	private totalAmortizationsGross = ZERO;
	private totalAmortizationsNet = ZERO;
	private totalTaxPaid = ZERO;
	private totalFees = ZERO;
	private realizedGainGross = ZERO;
	private firstBuyDate: IsoDate | null = null;

	/**
	 * Apply a single chronological transaction to this WEIGHTED_AVERAGE account.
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
				this.applySell(tx, gross, tax, fee);
				break;
			case 'AMORTIZATION':
				this.applyAmortization(gross, tax, fee);
				break;
			case 'DIVIDEND':
				this.applyDividend(gross, tax, fee);
				break;
			case 'JCP':
				this.applyJcp(gross, tax, fee);
				break;
			case 'SPLIT':
				this.applySplit(tx);
				break;
			default:
				throw new Error(`Unsupported transaction type for WEIGHTED_AVERAGE ledger: ${tx.type}`);
		}
	}

	/**
	 * Capture the current weighted-average position state as a snapshot.
	 */
	public snapshot(): WeightedAverageSnapshot {
		return {
			openQuantity: this.openQuantity,
			remainingCostBasis: this.remainingCostBasis,
			averageCost: this.averageCost,
			firstBuyDate: this.firstBuyDate
		};
	}

	/**
	 * Finalize the replayed WEIGHTED_AVERAGE ledger into a `WeightedAverageResult`.
	 */
	public toResult(): WeightedAverageResult {
		return {
			openQuantity: this.openQuantity,
			remainingCostBasis: this.remainingCostBasis,
			averageCost: this.averageCost,
			totalInvested: this.totalInvested,
			totalSalesGross: this.totalSalesGross,
			totalSalesNet: this.totalSalesNet,
			totalDividendsGross: this.totalDividendsGross,
			totalDividendsNet: this.totalDividendsNet,
			totalJcpGross: this.totalJcpGross,
			totalJcpNet: this.totalJcpNet,
			totalAmortizationsGross: this.totalAmortizationsGross,
			totalAmortizationsNet: this.totalAmortizationsNet,
			totalCashReceivedNet: this.totalDividendsNet
				.plus(this.totalJcpNet)
				.plus(this.totalAmortizationsNet),
			totalTaxPaid: this.totalTaxPaid,
			totalFees: this.totalFees,
			realizedGainGross: this.realizedGainGross
		};
	}

	/**
	 * Apply a BUY event by adding gross + fees to cost basis and recalculating average cost.
	 */
	private applyBuy(tx: LedgerTransaction, gross: Decimal, fee: Decimal): void {
		const qty = dOrZero(tx.quantity);
		if (qty.lte(ZERO)) {
			throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
		}

		this.firstBuyDate ??= tx.date;
		const cost = gross.plus(fee);
		this.openQuantity = this.openQuantity.plus(qty);
		this.remainingCostBasis = this.remainingCostBasis.plus(cost);
		this.averageCost = this.remainingCostBasis.div(this.openQuantity);
		this.totalInvested = this.totalInvested.plus(cost);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a SELL event, keeping average cost unchanged for remaining units
	 * and recording realized capital gain/loss.
	 */
	private applySell(tx: LedgerTransaction, gross: Decimal, tax: Decimal, fee: Decimal): void {
		const qty = dOrZero(tx.quantity);
		if (qty.lte(ZERO)) {
			throw new Error(`SELL transaction #${tx.id} must have a positive quantity`);
		}
		if (qty.gt(this.openQuantity)) {
			throw new Error(
				`Insufficient open quantity for disposal: short by ${qty.minus(this.openQuantity).toFixed()}`
			);
		}

		let allocatedCost: Decimal;
		if (qty.eq(this.openQuantity)) {
			allocatedCost = this.remainingCostBasis;
			this.openQuantity = ZERO;
			this.remainingCostBasis = ZERO;
			this.averageCost = ZERO;
		} else {
			const ratio = qty.div(this.openQuantity);
			allocatedCost = this.remainingCostBasis.times(ratio);
			this.openQuantity = this.openQuantity.minus(qty);
			this.remainingCostBasis = maxZero(this.remainingCostBasis.minus(allocatedCost));
			this.averageCost = this.remainingCostBasis.div(this.openQuantity);
		}

		this.totalSalesGross = this.totalSalesGross.plus(gross);
		this.totalSalesNet = this.totalSalesNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(gross.minus(fee).minus(allocatedCost));
	}

	/**
	 * Apply an AMORTIZATION event (e.g., FII principal return), reducing remaining
	 * cost basis and average cost floored at zero.
	 */
	private applyAmortization(gross: Decimal, tax: Decimal, fee: Decimal): void {
		const costReduced = gross.gte(this.remainingCostBasis) ? this.remainingCostBasis : gross;
		this.remainingCostBasis = maxZero(this.remainingCostBasis.minus(gross));
		this.averageCost = this.openQuantity.gt(ZERO)
			? this.remainingCostBasis.div(this.openQuantity)
			: ZERO;

		this.totalAmortizationsGross = this.totalAmortizationsGross.plus(gross);
		this.totalAmortizationsNet = this.totalAmortizationsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(gross.minus(costReduced).minus(fee));
	}

	/**
	 * Apply a DIVIDEND event to this WEIGHTED_AVERAGE account.
	 */
	private applyDividend(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalDividendsGross = this.totalDividendsGross.plus(gross);
		this.totalDividendsNet = this.totalDividendsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a JCP (Juros sobre Capital Próprio) event to this WEIGHTED_AVERAGE account.
	 */
	private applyJcp(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalJcpGross = this.totalJcpGross.plus(gross);
		this.totalJcpNet = this.totalJcpNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a SPLIT (desdobramento or grupamento) event, scaling openQuantity by `splitRatio`
	 * while preserving total remainingCostBasis.
	 */
	private applySplit(tx: LedgerTransaction): void {
		const ratio = dOrZero(tx.splitRatio);
		if (ratio.lte(ZERO)) {
			throw new Error(`SPLIT transaction #${tx.id} must have a positive split ratio`);
		}
		if (this.openQuantity.gt(ZERO)) {
			this.openQuantity = this.openQuantity.times(ratio);
			this.averageCost = this.remainingCostBasis.div(this.openQuantity);
		}
	}
}
