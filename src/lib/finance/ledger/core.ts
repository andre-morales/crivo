import type Decimal from 'decimal.js';
import type { TransactionType } from '#lib/server/db/schema';
import { type DecimalInput, dOrZero, ZERO } from '../decimal';
import type { IsoDate } from '#lib/utils/date.ts';

export interface LedgerTransaction {
	id: number;
	type: TransactionType;
	date: IsoDate;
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
 * Step any replayable ledger account across an ascending array of ISO dates in
 * a single chronological pass and capture a snapshot at each date.
 */
export function sampleAccountSnapshots<TSnapshot>(
	transactions: readonly LedgerTransaction[],
	dates: readonly string[],
	account: ReplayableAccount<TSnapshot>
): TSnapshot[] {
	if (dates.length === 0) return [];
	const sorted = sortTransactionsChronologically(transactions, dates[dates.length - 1]);
	const snapshots: TSnapshot[] = [];
	let txIdx = 0;

	for (const targetDate of dates) {
		while (txIdx < sorted.length && sorted[txIdx].date <= targetDate) {
			account.apply(sorted[txIdx]);
			txIdx += 1;
		}
		snapshots.push(account.snapshot());
	}

	return snapshots;
}
