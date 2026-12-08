/**
 * Shared daily portfolio valuation state and Time-Weighted Return (TWR) engine.
 */
import type Decimal from 'decimal.js';
import { computeBenchmarkSeries } from '../benchmarks';
import { ONE, ZERO } from '#lib/utils/decimal';
import { buildPerformanceTimeline, DailyPortfolioAccumulator } from './timeline';
import type { DailyPortfolioState, PortfolioPerformanceParams } from './types';

/**
 * Build the shared daily timeline, accumulate portfolio values and cash flows
 * across all assets, and compute TWR and benchmark wealth-index series.
 */
export function computeDailyPortfolioState(
	params: PortfolioPerformanceParams
): DailyPortfolioState | null {
	const { assets, asOfDate, marketData, marketBenchmarks } = params;
	const dates = buildPerformanceTimeline(assets, asOfDate);
	if (dates.length < 2) return null;

	const accumulator = new DailyPortfolioAccumulator(dates, asOfDate);
	for (const asset of assets) {
		accumulator.addAsset(asset, marketData);
	}

	const totals = accumulator.toTotals();
	return {
		dates,
		totals,
		levels: {
			curve: {
				gross: computeTwrLevels(totals.values.curve.gross, totals.cashIn, totals.cashOut.gross),
				net: computeTwrLevels(totals.values.curve.net, totals.cashIn, totals.cashOut.net)
			},
			market: {
				gross: computeTwrLevels(totals.values.market.gross, totals.cashIn, totals.cashOut.gross),
				net: computeTwrLevels(totals.values.market.net, totals.cashIn, totals.cashOut.net)
			}
		},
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
