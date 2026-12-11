import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { maxZero, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from '../../transactions';
import { BaseAccount, type LedgerTotals, replayAccount } from './core';

/**
 * Finalized Preço Médio Ponderado ledger replay result for Ações, FIIs, and ETFs.
 */
export interface WeightedAverageResult extends LedgerTotals {
	averageCost: Decimal;
}

/**
 * Point-in-time snapshot of a Preço Médio Ponderado position.
 */
export interface WeightedAverageSnapshot {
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
	asOfDate?: IsoDate
): WeightedAverageResult {
	return replayAccount(new WeightedAverageAccount(), transactions, asOfDate).toResult();
}

/**
 * Stateful Preço Médio Ponderado (weighted average cost) account for Ações, FIIs, and ETFs.
 */
export class WeightedAverageAccount extends BaseAccount<WeightedAverageSnapshot> {
	private openQuantity = ZERO;
	private remainingCostBasis = ZERO;
	private averageCost = ZERO;
	private firstBuyDate: IsoDate | null = null;

	/**
	 * Apply a single chronological transaction to this WEIGHTED_AVERAGE account.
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
			...this.buildBaseTotals(this.openQuantity, this.remainingCostBasis),
			averageCost: this.averageCost
		};
	}

	/**
	 * Apply a BUY event by adding gross + fees to cost basis and recalculating average cost.
	 */
	private applyBuy(tx: LedgerTransaction, gross: Decimal, fee: Decimal): void {
		const qty = tx.quantity ?? ZERO;
		if (qty.lte(ZERO)) {
			throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
		}

		this.firstBuyDate ??= tx.date;
		const cost = gross.plus(fee);
		this.openQuantity = this.openQuantity.plus(qty);
		this.remainingCostBasis = this.remainingCostBasis.plus(cost);
		this.averageCost = this.remainingCostBasis.div(this.openQuantity);
		this.recordBuy(cost, fee);
	}

	/**
	 * Apply a SELL event, keeping average cost unchanged for remaining units
	 * and recording realized capital gain/loss.
	 */
	private applySell(tx: LedgerTransaction, gross: Decimal, tax: Decimal, fee: Decimal): void {
		const qty = tx.quantity ?? ZERO;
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

		this.recordDisposal(gross, tax, fee, allocatedCost);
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

		this.recordAmortization(gross, tax, fee, costReduced);
	}

	/**
	 * Apply a SPLIT (desdobramento or grupamento) event, scaling openQuantity by `splitRatio`
	 * while preserving total remainingCostBasis.
	 */
	private applySplit(tx: LedgerTransaction): void {
		const ratio = tx.splitRatio ?? ZERO;
		if (ratio.lte(ZERO)) {
			throw new Error(`SPLIT transaction #${tx.id} must have a positive split ratio`);
		}
		if (this.openQuantity.gt(ZERO)) {
			this.openQuantity = this.openQuantity.times(ratio);
			this.averageCost = this.remainingCostBasis.div(this.openQuantity);
		}
	}
}
