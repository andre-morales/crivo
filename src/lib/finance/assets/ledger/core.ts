import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '#lib/utils/decimal';
import type { TransactionType } from '../../interfaces';
import type { LedgerTransaction } from '../../transactions';

/**
 * Common cash-flow, tax, fee, and realized-gain totals shared across ledger replay results.
 */
export interface LedgerTotals {
	openQuantity: Decimal;
	remainingCostBasis: Decimal;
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

/**
 * Single open acquisition lot tracked by FIFO ledger accounting.
 */
export interface OpenLot {
	txId: number;
	date: IsoDate;
	contractedRate: Decimal | null;
	originalQuantity: Decimal;
	quantity: Decimal;
	originalCostBasis: Decimal;
	costBasis: Decimal;
	unitCost: Decimal;
	taxAlreadyPaid: Decimal;
}

/**
 * Stateful ledger account contract stepped chronologically by `LedgerCursor`.
 */
export interface ReplayableAccount<TSnapshot> {
	apply: (tx: LedgerTransaction) => void;
	snapshot: () => TSnapshot;
}

/**
 * Abstract base ledger account holding shared cash-flow, tax, fee, and realized-gain
 * accumulators reused by `LotFifoAccount` and `WeightedAverageAccount`.
 */
export abstract class BaseAccount<TSnapshot> implements ReplayableAccount<TSnapshot> {
	protected totalInvested = ZERO;
	protected totalSalesGross = ZERO;
	protected totalSalesNet = ZERO;
	protected totalDividendsGross = ZERO;
	protected totalDividendsNet = ZERO;
	protected totalJcpGross = ZERO;
	protected totalJcpNet = ZERO;
	protected totalAmortizationsGross = ZERO;
	protected totalAmortizationsNet = ZERO;
	protected totalTaxPaid = ZERO;
	protected totalFees = ZERO;
	protected realizedGainGross = ZERO;

	/**
	 * Record invested capital and fees for a BUY event.
	 */
	protected recordBuy(costBasis: Decimal, fee: Decimal): void {
		this.totalInvested = this.totalInvested.plus(costBasis);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Record gross/net proceeds, tax, fees, and realized capital gain/loss for a disposal event.
	 */
	protected recordDisposal(
		gross: Decimal,
		tax: Decimal,
		fee: Decimal,
		allocatedCost: Decimal
	): void {
		this.totalSalesGross = this.totalSalesGross.plus(gross);
		this.totalSalesNet = this.totalSalesNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(gross.minus(fee).minus(allocatedCost));
	}

	/**
	 * Record gross/net amortization cash flow, tax, fees, and excess gain over reduced cost basis.
	 */
	protected recordAmortization(
		gross: Decimal,
		tax: Decimal,
		fee: Decimal,
		costReduced: Decimal
	): void {
		this.totalAmortizationsGross = this.totalAmortizationsGross.plus(gross);
		this.totalAmortizationsNet = this.totalAmortizationsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
		this.realizedGainGross = this.realizedGainGross.plus(gross.minus(costReduced).minus(fee));
	}

	/**
	 * Apply a DIVIDEND cash distribution event.
	 */
	protected applyDividend(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalDividendsGross = this.totalDividendsGross.plus(gross);
		this.totalDividendsNet = this.totalDividendsNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Apply a JCP (Juros sobre Capital Próprio) distribution event.
	 */
	protected applyJcp(gross: Decimal, tax: Decimal, fee: Decimal): void {
		this.totalJcpGross = this.totalJcpGross.plus(gross);
		this.totalJcpNet = this.totalJcpNet.plus(gross.minus(tax).minus(fee));
		this.totalTaxPaid = this.totalTaxPaid.plus(tax);
		this.totalFees = this.totalFees.plus(fee);
	}

	/**
	 * Build the shared `LedgerTotals` slice for finalized ledger replay results.
	 */
	protected buildBaseTotals(
		openQuantity: Decimal,
		remainingCostBasis: Decimal,
		extraCashReceivedNet: Decimal = ZERO
	): LedgerTotals {
		return {
			openQuantity,
			remainingCostBasis,
			totalInvested: this.totalInvested,
			totalSalesGross: this.totalSalesGross,
			totalSalesNet: this.totalSalesNet,
			totalDividendsGross: this.totalDividendsGross,
			totalDividendsNet: this.totalDividendsNet,
			totalJcpGross: this.totalJcpGross,
			totalJcpNet: this.totalJcpNet,
			totalAmortizationsGross: this.totalAmortizationsGross,
			totalAmortizationsNet: this.totalAmortizationsNet,
			totalCashReceivedNet: extraCashReceivedNet
				.plus(this.totalDividendsNet)
				.plus(this.totalJcpNet)
				.plus(this.totalAmortizationsNet),
			totalTaxPaid: this.totalTaxPaid,
			totalFees: this.totalFees,
			realizedGainGross: this.realizedGainGross
		};
	}

	/**
	 * Apply a single chronological transaction to this ledger account.
	 */
	public abstract apply(tx: LedgerTransaction): void;

	/**
	 * Capture the current position state as a point-in-time snapshot.
	 */
	public abstract snapshot(): TSnapshot;
}

/**
 * Sort transactions chronologically up to `asOfDate` and replay them into `account`.
 */
export function replayAccount<TAccount extends ReplayableAccount<unknown>>(
	account: TAccount,
	transactions: readonly LedgerTransaction[],
	asOfDate?: IsoDate
): TAccount {
	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	for (const tx of sorted) {
		account.apply(tx);
	}
	return account;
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
>(transactions: readonly T[], asOfDate?: IsoDate): T[] {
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
		: (tx.quantity ?? ZERO);

	if (qty.lte(ZERO)) {
		throw new Error(`${tx.type} transaction #${tx.id} must have a positive quantity`);
	}
	return qty;
}

/**
 * Monotonic forward cursor stepping a `ReplayableAccount` across chronological
 * ledger transactions and capturing point-in-time snapshots on demand.
 */
export abstract class LedgerCursor<TSnapshot> {
	private readonly sorted: readonly LedgerTransaction[];
	private readonly account: ReplayableAccount<TSnapshot>;
	private txIdx = 0;

	/**
	 * Initialize a chronological ledger cursor for transactions on or before `maxDate`.
	 */
	public constructor(
		transactions: readonly LedgerTransaction[],
		account: ReplayableAccount<TSnapshot>,
		maxDate?: IsoDate
	) {
		this.sorted = sortTransactionsChronologically(transactions, maxDate);
		this.account = account;
	}

	/**
	 * Advance the underlying account through all transactions on or before `targetDate`
	 * and return a point-in-time snapshot of the account state.
	 */
	public sampleAt(targetDate: IsoDate): TSnapshot {
		while (this.txIdx < this.sorted.length && this.sorted[this.txIdx].date <= targetDate) {
			this.account.apply(this.sorted[this.txIdx]);
			this.txIdx += 1;
		}
		return this.account.snapshot();
	}
}
