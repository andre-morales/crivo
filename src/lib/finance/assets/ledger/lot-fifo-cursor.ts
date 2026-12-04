import type { IsoDate } from '#lib/utils/date';
import type { LedgerTransaction } from '../../transactions';
import { LedgerCursor, type OpenLot } from './core';
import { LotFifoAccount } from './lot-fifo';

/**
 * Monotonic forward cursor that steps a LOT_FIFO account across chronological
 * transactions and returns cloned open-lot snapshots at each sampled date.
 */
export class LotFifoCursor extends LedgerCursor<OpenLot[]> {
	/**
	 * Initialize a LOT_FIFO cursor over transactions on or before `maxDate`.
	 */
	public constructor(transactions: readonly LedgerTransaction[], maxDate?: IsoDate) {
		super(transactions, new LotFifoAccount(), maxDate);
	}
}
