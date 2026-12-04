import type { IsoDate } from '#lib/utils/date';
import type { LedgerTransaction } from '../../transactions';
import { LedgerCursor } from './core';
import { WeightedAverageAccount, type WeightedAverageSnapshot } from './weighted-average';

/**
 * Monotonic forward cursor that steps a WEIGHTED_AVERAGE account across chronological
 * transactions and returns position state snapshots at each sampled date.
 */
export class WeightedAverageCursor extends LedgerCursor<WeightedAverageSnapshot> {
	/**
	 * Initialize a WEIGHTED_AVERAGE cursor over transactions on or before `maxDate`.
	 */
	public constructor(transactions: readonly LedgerTransaction[], maxDate?: IsoDate) {
		super(transactions, new WeightedAverageAccount(), maxDate);
	}
}
