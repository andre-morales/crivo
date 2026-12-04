import type Decimal from 'decimal.js';
import type { TransactionType } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '../decimal';

export interface LedgerTransaction {
	id: number;
	type: TransactionType;
	date: IsoDate;
	quantity?: Decimal | null;
	unitPrice?: Decimal | null;
	grossAmount: Decimal;
	taxAmount?: Decimal | null;
	feeAmount?: Decimal | null;
	contractedRate?: Decimal | null;
	splitRatio?: Decimal | null;
}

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

export interface ReplayableAccount<TSnapshot> {
	apply: (tx: LedgerTransaction) => void;
	snapshot: () => TSnapshot;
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
