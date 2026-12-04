/**
 * Shared daily portfolio valuation state and Time-Weighted Return (TWR) engine.
 */
import type Decimal from 'decimal.js';
import { computeBenchmarkSeries } from '../benchmarks';
import { ONE, ZERO } from '../decimal';
import { createAssetDailyCursor } from './cursors/factory';
import { buildPerformanceTimeline, DailyPortfolioAccumulator } from './timeline';
import type { DailyPortfolioState, PortfolioPerformanceParams } from './types';

/**
 * Build the shared daily timeline, accumulate portfolio values and cash flows
 * via per-asset streaming cursors, and compute TWR and benchmark wealth-index series.
 */
export function computeDailyPortfolioState(
	params: PortfolioPerformanceParams
): DailyPortfolioState | null {
	const { assets, asOfDate, marketData, marketBenchmarks } = params;
	const dates = buildPerformanceTimeline(assets, asOfDate);
	if (dates.length < 2) return null;

	const accumulator = new DailyPortfolioAccumulator(dates, asOfDate);
	for (const asset of assets) {
		accumulator.recordCashFlows(asset.transactions);
		accumulator.recordDailyValues(createAssetDailyCursor(asset, asOfDate, marketData));
	}

	const totals = accumulator.toTotals();
	return {
		dates,
		totals,
		curveGrossLevels: computeTwrLevels(totals.curveGross, totals.cashIn, totals.cashOutGross),
		curveNetLevels: computeTwrLevels(totals.curveNet, totals.cashIn, totals.cashOutNet),
		marketGrossLevels: computeTwrLevels(totals.marketGross, totals.cashIn, totals.cashOutGross),
		marketNetLevels: computeTwrLevels(totals.marketNet, totals.cashIn, totals.cashOutNet),
		benchmarks: computeBenchmarkSeries({ dates, marketData, marketBenchmarks })
	};
}

/**
 * Compute Time-Weighted Return (Cota da Carteira) wealth-index levels starting at 1.
 */
function computeTwrLevels(
	values: readonly Decimal[],
	cashIn: readonly Decimal[],
	cashOut: readonly Decimal[]
): Decimal[] {
	const levels: Decimal[] = [ONE];
	for (let i = 1; i < values.length; i++) {
		const prevValue = values[i - 1];
		if (prevValue.lte(ZERO)) {
			levels.push(levels[i - 1]);
			continue;
		}
		const numerator = values[i].minus(cashIn[i]).plus(cashOut[i]);
		const factor = numerator.gt(ZERO) ? numerator.div(prevValue) : ZERO;
		levels.push(levels[i - 1].times(factor));
	}
	return levels;
}
