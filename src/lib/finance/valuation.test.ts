import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { d, ZERO } from '#lib/utils/decimal';
import type { LedgerTransaction } from './transactions';
import {
	adjustQuoteForSubsequentSplits,
	findLatestValuationOnOrBefore,
	type MarketValuationSnapshot,
	ValuationCursor
} from './valuation';

describe('ValuationCursor', () => {
	it('returns null before the first snapshot, carries forward across gaps, and picks the last same-day entry', () => {
		const snapshots: MarketValuationSnapshot[] = [
			{ date: toIsoDate('2025-02-10'), unitPrice: d('120') },
			{ date: toIsoDate('2025-01-10'), unitPrice: d('100') },
			{ date: toIsoDate('2025-01-10'), unitPrice: d('102.50') }
		];

		const cursor = new ValuationCursor(snapshots);

		expect(cursor.sampleAt(toIsoDate('2025-01-05'))).toBeNull();
		expect(cursor.sampleAt(toIsoDate('2025-01-10'))?.unitPrice.toFixed(2)).toBe('102.50');
		expect(cursor.sampleAt(toIsoDate('2025-01-25'))?.unitPrice.toFixed(2)).toBe('102.50');
		expect(cursor.sampleAt(toIsoDate('2025-02-10'))?.unitPrice.toFixed(2)).toBe('120.00');
		expect(cursor.sampleAt(toIsoDate('2025-03-01'))?.unitPrice.toFixed(2)).toBe('120.00');
	});

	it('returns null on every date when initialized with no snapshots', () => {
		const cursor = new ValuationCursor([]);
		expect(cursor.sampleAt(toIsoDate('2025-01-02'))).toBeNull();
	});
});

describe('findLatestValuationOnOrBefore', () => {
	it('matches ValuationCursor semantics including same-day tie-breaking', () => {
		const snapshots: MarketValuationSnapshot[] = [
			{ date: toIsoDate('2025-01-10'), unitPrice: d('100') },
			{ date: toIsoDate('2025-01-10'), unitPrice: d('105') },
			{ date: toIsoDate('2025-02-01'), unitPrice: d('110') }
		];

		expect(findLatestValuationOnOrBefore(snapshots, toIsoDate('2025-01-09'))).toBeNull();
		expect(
			findLatestValuationOnOrBefore(snapshots, toIsoDate('2025-01-10'))?.unitPrice.toFixed(2)
		).toBe('105.00');
		expect(
			findLatestValuationOnOrBefore(snapshots, toIsoDate('2025-01-20'))?.unitPrice.toFixed(2)
		).toBe('105.00');
		expect(
			findLatestValuationOnOrBefore(snapshots, toIsoDate('2025-02-01'))?.unitPrice.toFixed(2)
		).toBe('110.00');
	});
});

describe('adjustQuoteForSubsequentSplits', () => {
	it('divides pre-split quotes by splits strictly after the snapshot date and up to asOfDate', () => {
		const snapshot: MarketValuationSnapshot = {
			date: toIsoDate('2025-01-10'),
			unitPrice: d('100')
		};
		const txs: LedgerTransaction[] = [
			{
				id: 1,
				type: 'SPLIT',
				date: toIsoDate('2025-01-10'),
				grossAmount: ZERO,
				splitRatio: d('2')
			},
			{
				id: 2,
				type: 'SPLIT',
				date: toIsoDate('2025-02-01'),
				grossAmount: ZERO,
				splitRatio: d('2')
			},
			{
				id: 3,
				type: 'SPLIT',
				date: toIsoDate('2025-03-01'),
				grossAmount: ZERO,
				splitRatio: d('5')
			}
		];

		expect(adjustQuoteForSubsequentSplits(snapshot, txs, toIsoDate('2025-01-20')).toFixed(2)).toBe(
			'100.00'
		);
		expect(adjustQuoteForSubsequentSplits(snapshot, txs, toIsoDate('2025-02-15')).toFixed(2)).toBe(
			'50.00'
		);
		expect(adjustQuoteForSubsequentSplits(snapshot, txs, toIsoDate('2025-03-01')).toFixed(2)).toBe(
			'10.00'
		);
	});
});
