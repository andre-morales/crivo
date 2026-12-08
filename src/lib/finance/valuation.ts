/**
 * Shared market valuation snapshot types, lookup helpers, and monotonic cursor.
 */
import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { ONE } from '#lib/utils/decimal';
import type { LedgerTransaction } from './transactions';

export interface MarketValuationSnapshot {
	date: IsoDate;
	unitPrice: Decimal;
}

export interface ValuationTracks<T> {
	curve: GrossNet<T>;
	market: GrossNet<T>;
}

export interface GrossNet<T> {
	gross: T;
	net: T;
}

export type PriceSource = 'MARKET' | 'COST_BASIS' | 'CLOSED';

/**
 * Monotonic forward cursor over sorted market valuation snapshots so daily
 * timeline passes resolve the latest snapshot on or before each date in O(1) amortized time.
 */
export class ValuationCursor {
	private readonly sorted: readonly MarketValuationSnapshot[];
	private idx = -1;

	/**
	 * Sort market valuation snapshots ascending by date.
	 */
	public constructor(valuations: readonly MarketValuationSnapshot[]) {
		this.sorted = [...valuations].sort((a, b) => a.date.localeCompare(b.date));
	}

	/**
	 * Advance monotonically to `targetDate` and return the latest valuation snapshot
	 * recorded on or before `targetDate`, carrying forward prior quotes across unquoted
	 * days (or returning `null` if no snapshot exists on or before `targetDate`).
	 * When multiple snapshots share the same date, the last one wins.
	 */
	public sampleAt(targetDate: IsoDate): MarketValuationSnapshot | null {
		while (this.idx + 1 < this.sorted.length && this.sorted[this.idx + 1].date <= targetDate) {
			this.idx += 1;
		}
		return this.idx >= 0 ? this.sorted[this.idx] : null;
	}
}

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
			cumulativeSplit = cumulativeSplit.times(tx.splitRatio);
		}
	}
	return snapshot.unitPrice.div(cumulativeSplit);
}

/**
 * Transform both `gross` and `net` fields of a `GrossNet` pair.
 */
export function mapGrossNet<T, U>(pair: GrossNet<T>, fn: (value: T) => U): GrossNet<U> {
	return { gross: fn(pair.gross), net: fn(pair.net) };
}

/**
 * Transform all four curve/market and gross/net tracks uniformly.
 */
export function mapValuationTracks<T, U>(
	tracks: ValuationTracks<T>,
	fn: (value: T) => U
): ValuationTracks<U> {
	return {
		curve: mapGrossNet(tracks.curve, fn),
		market: mapGrossNet(tracks.market, fn)
	};
}
