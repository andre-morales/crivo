/**
 * Core transaction ledger event shape shared across root primitives,
 * single-asset engines, and multi-asset portfolio engines.
 */
import type Decimal from 'decimal.js';
import type { TransactionType } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';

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
