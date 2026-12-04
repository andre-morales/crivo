/**
 * Chart-oriented timeline downsampling preserving boundary dates and a full-resolution recent tail.
 */
import { addCalendarDays, type IsoDate } from '#lib/utils/date';
import type { BenchmarkSeriesResult } from '../benchmarks';
import { mapGrossNet, mapValuationTracks } from '../valuation';
import type { PortfolioComparisonSeries, PortfolioPerformanceSeries } from './types';

const DOWNSAMPLE_THRESHOLD = 300;
const FULL_RESOLUTION_TAIL_DAYS = 180;
const EARLY_STRIDE = 5;

/**
 * Downsample a performance series when its timeline exceeds `DOWNSAMPLE_THRESHOLD`.
 */
export function downsamplePerformanceSeries<B extends BenchmarkSeriesResult>(
	series: PortfolioPerformanceSeries<B>,
	keepIndices = computeDownsampleIndices(series.dates)
): PortfolioPerformanceSeries<B> {
	if (!keepIndices) return series;

	return {
		dates: pickIndices(series.dates, keepIndices),
		levels: mapValuationTracks(series.levels, (arr) => pickIndices(arr, keepIndices)),
		hasMarketData: series.hasMarketData,
		isPortfolioEstimated: series.isPortfolioEstimated,
		benchmarks: series.benchmarks.map((bench) => ({
			...bench,
			levels: bench.hasData ? pickIndices(bench.levels, keepIndices) : []
		}))
	};
}

/**
 * Downsample a full comparison series (TWR + R$ wealth + Shadow Portfolios) using the same index set.
 */
export function downsampleComparisonSeries(
	series: PortfolioComparisonSeries
): PortfolioComparisonSeries {
	const keepIndices = computeDownsampleIndices(series.dates);
	if (!keepIndices) return series;

	const base = downsamplePerformanceSeries(series, keepIndices);
	return {
		...base,
		values: mapValuationTracks(series.values, (arr) => pickIndices(arr, keepIndices)),
		cumulativeInvested: mapGrossNet(series.cumulativeInvested, (arr) =>
			pickIndices(arr, keepIndices)
		),
		benchmarks: base.benchmarks.map((bench) => ({
			...bench,
			shadow: mapGrossNet(bench.shadow, (entry) => ({
				...entry,
				values: bench.hasData ? pickIndices(entry.values, keepIndices) : []
			}))
		}))
	};
}

/**
 * Compute preserved timeline indices when `dates.length > DOWNSAMPLE_THRESHOLD`, keeping the last
 * 180 calendar days at full resolution and preserving the first and last dates; otherwise `null`.
 */
function computeDownsampleIndices(dates: readonly IsoDate[]): number[] | null {
	const n = dates.length;
	if (n <= DOWNSAMPLE_THRESHOLD) return null;

	const tailCutoff = addCalendarDays(dates[n - 1], -FULL_RESOLUTION_TAIL_DAYS);
	const keepIndices: number[] = [];

	for (let i = 0; i < n; i++) {
		const isBoundary = i === 0 || i === n - 1;
		const isRecent = dates[i] >= tailCutoff;
		const isStride = i % EARLY_STRIDE === 0;
		if (isBoundary || isRecent || isStride) {
			keepIndices.push(i);
		}
	}

	return keepIndices;
}

/**
 * Pick elements at the specified sorted indices.
 */
function pickIndices<T>(items: readonly T[], indices: readonly number[]): T[] {
	return indices.map((idx) => items[idx]);
}
