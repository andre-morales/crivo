/**
 * Shared market valuation snapshot types and lookup helpers.
 */
import type { DecimalInput } from './decimal';

export interface MarketValuationSnapshot {
	date: string; // YYYY-MM-DD
	unitPrice: DecimalInput;
}

export type PriceSource = 'MARKET' | 'COST_BASIS' | 'CLOSED';

/**
 * Find the most recent market valuation on or before `asOfDate`.
 * If multiple snapshots share the same latest date, the last one wins.
 */
export function findLatestValuationOnOrBefore(
	valuations: readonly MarketValuationSnapshot[],
	asOfDate: string
): MarketValuationSnapshot | null {
	let latest: MarketValuationSnapshot | null = null;
	for (const val of valuations) {
		if (val.date > asOfDate) continue;
		if (!latest || val.date >= latest.date) {
			latest = val;
		}
	}
	return latest;
}
