/**
 * Shared market valuation snapshot types and lookup helpers.
 */
import type Decimal from 'decimal.js';
import { d, type DecimalInput, ONE } from './decimal';
import type { LedgerTransaction } from './ledger/core';
import type { IsoDate } from '#lib/utils/date.ts';

export interface MarketValuationSnapshot {
	date: IsoDate; // YYYY-MM-DD
	unitPrice: DecimalInput;
}

export type PriceSource = 'MARKET' | 'COST_BASIS' | 'CLOSED';

/**
 * Find the most recent market valuation on or before `asOfDate`.
 * If multiple snapshots share the same latest date, the last one wins.
 */
export function findLatestValuationOnOrBefore(
	valuations: readonly MarketValuationSnapshot[],
	asOfDate: IsoDate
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

/**
 * Adjust a pre-split quote by any SPLIT events occurring strictly after `snapshot.date`
 * and on or before `asOfDate` so split-adjusted quantities match quote scale.
 */
export function adjustQuoteForSubsequentSplits(
	snapshot: MarketValuationSnapshot,
	transactions: readonly LedgerTransaction[],
	asOfDate: IsoDate
): Decimal {
	let cumulativeSplit = ONE;
	for (const tx of transactions) {
		if (tx.type !== 'SPLIT') continue;
		if (tx.date > snapshot.date && tx.date <= asOfDate && tx.splitRatio) {
			cumulativeSplit = cumulativeSplit.times(d(tx.splitRatio));
		}
	}
	return d(snapshot.unitPrice).div(cumulativeSplit);
}
