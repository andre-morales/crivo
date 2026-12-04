/**
 * Portfolio R$ wealth, cumulative net invested capital, and counterfactual
 * Shadow Portfolio ("E se...") comparison engine.
 */
import type Decimal from 'decimal.js';
import { maxZero, ZERO } from '../decimal';
import { computeDailyPortfolioState } from './daily-state';
import { downsampleComparisonSeries } from './downsample';
import type {
	BenchmarkComparisonSeries,
	PortfolioComparisonSeries,
	PortfolioPerformanceParams
} from './types';

/**
 * Calculate daily portfolio R$ wealth, cumulative net invested capital, Total Return TWR,
 * and counterfactual Shadow Portfolio series ("E se...") across all benchmarks up to `asOfDate`.
 */
export function calculatePortfolioComparison(
	params: PortfolioPerformanceParams
): PortfolioComparisonSeries | null {
	const state = computeDailyPortfolioState(params);
	if (!state) return null;

	const { totals, benchmarks } = state;
	const cumulativeInvestedGross = computeCumulativeNetInvested(totals.cashIn, totals.cashOutGross);
	const cumulativeInvestedNet = computeCumulativeNetInvested(totals.cashIn, totals.cashOutNet);

	const comparisonBenchmarks: BenchmarkComparisonSeries[] = benchmarks.map((bench) => {
		if (!bench.hasData || bench.levels.length === 0) {
			return {
				...bench,
				shadowGrossValues: [],
				shadowNetValues: [],
				shadowGrossProfit: null,
				shadowNetProfit: null
			};
		}

		const grossShadow = computeShadowPortfolio(bench.levels, totals.cashIn, totals.cashOutGross);
		const netShadow = computeShadowPortfolio(bench.levels, totals.cashIn, totals.cashOutNet);

		return {
			...bench,
			shadowGrossValues: grossShadow.values,
			shadowNetValues: netShadow.values,
			shadowGrossProfit: grossShadow.profit,
			shadowNetProfit: netShadow.profit
		};
	});

	return downsampleComparisonSeries({
		dates: state.dates,
		curveGrossLevels: state.curveGrossLevels,
		curveNetLevels: state.curveNetLevels,
		marketGrossLevels: state.marketGrossLevels,
		marketNetLevels: state.marketNetLevels,
		curveGrossValues: totals.curveGross,
		curveNetValues: totals.curveNet,
		marketGrossValues: totals.marketGross,
		marketNetValues: totals.marketNet,
		cumulativeInvestedGross,
		cumulativeInvestedNet,
		hasMarketData: totals.hasMarketData,
		isPortfolioEstimated: totals.isPortfolioEstimated,
		benchmarks: comparisonBenchmarks
	});
}

/**
 * Replay portfolio cash inflows and withdrawals into a counterfactual benchmark account
 * while tracking actual paid-out cash so over-withdrawals stay exact in `profit`.
 */
function computeShadowPortfolio(
	benchLevels: readonly Decimal[],
	cashIn: readonly Decimal[],
	cashOut: readonly Decimal[]
): { values: Decimal[]; profit: Decimal } {
	const values: Decimal[] = [];
	let shadow = ZERO;
	let totalCashIn = ZERO;
	let totalActualOut = ZERO;

	for (let i = 0; i < benchLevels.length; i++) {
		if (i > 0 && benchLevels[i - 1].gt(ZERO)) {
			shadow = shadow.times(benchLevels[i].div(benchLevels[i - 1]));
		}
		const deposit = cashIn[i];
		const requestedOut = maxZero(cashOut[i]);
		totalCashIn = totalCashIn.plus(deposit);

		const beforeOut = shadow.plus(deposit);
		const actualOut = requestedOut.gt(beforeOut) ? beforeOut : requestedOut;
		totalActualOut = totalActualOut.plus(actualOut);
		shadow = beforeOut.minus(actualOut);
		values.push(shadow);
	}

	const profit = shadow.plus(totalActualOut).minus(totalCashIn);
	return { values, profit };
}

/**
 * Compute running cumulative net capital invested (`sum(cashIn - cashOut)`).
 */
function computeCumulativeNetInvested(
	cashIn: readonly Decimal[],
	cashOut: readonly Decimal[]
): Decimal[] {
	const cumulative: Decimal[] = [];
	let running = ZERO;
	for (let i = 0; i < cashIn.length; i++) {
		running = running.plus(cashIn[i]).minus(cashOut[i]);
		cumulative.push(running);
	}
	return cumulative;
}
