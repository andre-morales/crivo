/**
 * Portfolio-wide Time-Weighted Return (TWR / Cota da Carteira) entry point.
 */
import { computeDailyPortfolioState } from './daily-state';
import { downsamplePerformanceSeries } from './downsample';
import type { PortfolioPerformanceParams, PortfolioPerformanceSeries } from './types';

/**
 * Calculate portfolio-wide Total Return TWR wealth-index levels (starting at 1)
 * and aligned benchmark series up to `asOfDate`.
 */
export function calculatePortfolioPerformance(
	params: PortfolioPerformanceParams
): PortfolioPerformanceSeries | null {
	const state = computeDailyPortfolioState(params);
	if (!state) return null;

	return downsamplePerformanceSeries({
		dates: state.dates,
		curveGrossLevels: state.curveGrossLevels,
		curveNetLevels: state.curveNetLevels,
		marketGrossLevels: state.marketGrossLevels,
		marketNetLevels: state.marketNetLevels,
		hasMarketData: state.totals.hasMarketData,
		isPortfolioEstimated: state.totals.isPortfolioEstimated,
		benchmarks: state.benchmarks
	});
}
