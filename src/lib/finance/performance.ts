/**
 * Portfolio-wide Time-Weighted Return (TWR / Cota da Carteira) engine.
 *
 * Computes daily cumulative wealth-index levels across all asset classes
 * (Renda Fixa, Fundos, FIIs, ETFs, Ações) on both Curva and Mercado bases,
 * Bruto and Líquido, paired with cumulative benchmark series.
 */
import type Decimal from 'decimal.js';
import type { AssetClass, TaxRegime } from '#lib/server/db/schema';
import { addCalendarDays, type IsoDate } from '#lib/utils/date';
import {
	type BenchmarkDefinition,
	type BenchmarkSeriesResult,
	computeBenchmarkSeries
} from './benchmarks';
import { maxZero, ONE, ZERO, zeroArray } from './decimal';
import { listBusinessDays } from './fixed-income/calendar';
import { type FixedIncomeTermsInput, sampleFixedIncomeCurve } from './fixed-income/curve';
import type { LedgerTransaction } from './ledger/core';
import { sampleLotFifoOpenLots } from './ledger/lot-fifo';
import { sampleWeightedAverageStates } from './ledger/weighted-average';
import type { MarketData } from './market-data';
import { estimatePositionTax } from './tax';
import { adjustQuoteForSubsequentSplits, type MarketValuationSnapshot } from './valuation';

const DOWNSAMPLE_THRESHOLD = 300;
const FULL_RESOLUTION_TAIL_DAYS = 180;
const EARLY_STRIDE = 5;

export interface PerformanceAssetInput {
	assetId: number;
	assetClass: AssetClass;
	taxRegime: TaxRegime;
	terms: FixedIncomeTermsInput | null;
	transactions: readonly LedgerTransaction[];
	marketValuations: readonly MarketValuationSnapshot[];
}

export interface PortfolioPerformanceSeries<
	B extends BenchmarkSeriesResult = BenchmarkSeriesResult
> {
	dates: IsoDate[];
	curveGrossLevels: Decimal[];
	curveNetLevels: Decimal[];
	marketGrossLevels: Decimal[];
	marketNetLevels: Decimal[];
	hasMarketData: boolean;
	isPortfolioEstimated: boolean;
	benchmarks: B[];
}

export interface BenchmarkComparisonSeries extends BenchmarkSeriesResult {
	shadowGrossValues: Decimal[];
	shadowNetValues: Decimal[];
	shadowGrossProfit: Decimal | null;
	shadowNetProfit: Decimal | null;
}

export interface PortfolioComparisonSeries extends PortfolioPerformanceSeries<BenchmarkComparisonSeries> {
	curveGrossValues: Decimal[];
	curveNetValues: Decimal[];
	marketGrossValues: Decimal[];
	marketNetValues: Decimal[];
	cumulativeInvestedGross: Decimal[];
	cumulativeInvestedNet: Decimal[];
}

interface PortfolioPerformanceParams {
	assets: readonly PerformanceAssetInput[];
	asOfDate: IsoDate;
	marketData?: MarketData;
	marketBenchmarks?: readonly BenchmarkDefinition[];
}

interface DailyPortfolioTotals {
	curveGross: Decimal[];
	curveNet: Decimal[];
	marketGross: Decimal[];
	marketNet: Decimal[];
	cashIn: Decimal[];
	cashOutGross: Decimal[];
	cashOutNet: Decimal[];
	hasMarketData: boolean;
	isPortfolioEstimated: boolean;
}

interface DailyPortfolioState {
	dates: IsoDate[];
	totals: DailyPortfolioTotals;
	curveGrossLevels: Decimal[];
	curveNetLevels: Decimal[];
	marketGrossLevels: Decimal[];
	marketNetLevels: Decimal[];
	benchmarks: BenchmarkSeriesResult[];
}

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
 * Build the shared daily timeline, accumulate portfolio values and cash flows,
 * and compute TWR and benchmark wealth-index series.
 */
function computeDailyPortfolioState(
	params: PortfolioPerformanceParams
): DailyPortfolioState | null {
	const { assets, asOfDate, marketData, marketBenchmarks } = params;
	const dates = buildPerformanceTimeline(assets, asOfDate);
	if (dates.length < 2) return null;

	const dateIndexByIso = new Map<string, number>();
	for (let i = 0; i < dates.length; i++) {
		dateIndexByIso.set(dates[i], i);
	}

	const totals: DailyPortfolioTotals = {
		curveGross: zeroArray(dates.length),
		curveNet: zeroArray(dates.length),
		marketGross: zeroArray(dates.length),
		marketNet: zeroArray(dates.length),
		cashIn: zeroArray(dates.length),
		cashOutGross: zeroArray(dates.length),
		cashOutNet: zeroArray(dates.length),
		hasMarketData: false,
		isPortfolioEstimated: false
	};

	for (const asset of assets) {
		accumulateAssetCashFlows(asset.transactions, dateIndexByIso, asOfDate, totals);
		accumulateAssetDailyValues(asset, dates, totals, marketData);
	}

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

/**
 * Build a deduplicated ascending array of sample dates spanning from the
 * earliest transaction date on or before `asOfDate` through `asOfDate`.
 */
function buildPerformanceTimeline(
	assets: readonly PerformanceAssetInput[],
	asOfDate: IsoDate
): IsoDate[] {
	let earliestDate: IsoDate | null = null;
	for (const asset of assets) {
		for (const tx of asset.transactions) {
			if (tx.date <= asOfDate && (earliestDate === null || tx.date < earliestDate)) {
				earliestDate = tx.date;
			}
		}
	}

	if (!earliestDate || earliestDate >= asOfDate) return [];

	const dateSet = new Set<IsoDate>([earliestDate, asOfDate]);
	for (const bizDay of listBusinessDays(earliestDate, asOfDate)) {
		dateSet.add(bizDay);
	}
	for (const asset of assets) {
		for (const tx of asset.transactions) {
			if (tx.date >= earliestDate && tx.date <= asOfDate) {
				dateSet.add(tx.date);
			}
		}
		for (const val of asset.marketValuations) {
			if (val.date >= earliestDate && val.date <= asOfDate) {
				dateSet.add(val.date);
			}
		}
	}

	return [...dateSet].sort();
}

/**
 * Accumulate daily external cash inflows and outflows for a single asset.
 */
function accumulateAssetCashFlows(
	transactions: readonly LedgerTransaction[],
	dateIndexByIso: ReadonlyMap<string, number>,
	asOfDate: string,
	totals: DailyPortfolioTotals
): void {
	for (const tx of transactions) {
		if (tx.date > asOfDate) continue;
		const idx = dateIndexByIso.get(tx.date);
		if (idx === undefined) continue;

		const gross = tx.grossAmount;
		const tax = tx.taxAmount ?? ZERO;
		const fee = tx.feeAmount ?? ZERO;

		switch (tx.type) {
			case 'BUY':
				totals.cashIn[idx] = totals.cashIn[idx].plus(gross).plus(fee);
				break;
			case 'SELL':
			case 'MATURITY':
			case 'COUPON':
			case 'DIVIDEND':
			case 'JCP':
			case 'AMORTIZATION':
				totals.cashOutGross[idx] = totals.cashOutGross[idx].plus(gross).minus(fee);
				totals.cashOutNet[idx] = totals.cashOutNet[idx].plus(gross).minus(tax).minus(fee);
				break;
			case 'COME_COTAS':
				// Gross TWR treats come-cotas as a tax withdrawal so gross return stays pre-tax
				totals.cashOutGross[idx] = totals.cashOutGross[idx].plus(tax);
				break;
			case 'SPLIT':
				break;
		}
	}
}

/**
 * Dispatch an asset to its class-specific single-pass valuation sampler.
 */
function accumulateAssetDailyValues(
	asset: PerformanceAssetInput,
	dates: readonly IsoDate[],
	totals: DailyPortfolioTotals,
	marketData?: MarketData
): void {
	const valuations = new ValuationCursor(asset.marketValuations);

	if (asset.assetClass === 'RENDA_FIXA' && asset.terms) {
		accumulateRfDailyValues(asset, valuations, dates, totals, marketData);
		return;
	}
	if (asset.assetClass === 'FUNDO') {
		accumulateFundDailyValues(asset, valuations, dates, totals);
		return;
	}
	accumulateVariableDailyValues(asset, valuations, dates, totals);
}

/**
 * Accumulate daily Curva & Mercado (Bruto & Líquido) totals for a Renda Fixa asset.
 */
function accumulateRfDailyValues(
	asset: PerformanceAssetInput,
	valuations: ValuationCursor,
	dates: readonly IsoDate[],
	totals: DailyPortfolioTotals,
	marketData?: MarketData
): void {
	const curveSamples = sampleFixedIncomeCurve({
		terms: asset.terms!,
		transactions: asset.transactions,
		dates,
		marketData
	});
	const lotSamples = sampleLotFifoOpenLots(asset.transactions, dates);

	for (let i = 0; i < dates.length; i++) {
		const latestVal = valuations.latestOnOrBefore(dates[i]);
		const curveSample = curveSamples[i];
		const openLots = lotSamples[i];
		if (curveSample.isEstimated) totals.isPortfolioEstimated = true;

		const curveByTxId = new Map(curveSample.lots.map((l) => [l.txId, l.curveValue]));
		const curveGross = curveSample.totalCurveValue;
		const curveNet =
			openLots.length > 0
				? estimatePositionTax(
						openLots.map((lot) => ({
							txId: lot.txId,
							date: lot.date,
							remainingCostBasis: lot.costBasis,
							currentValue: curveByTxId.get(lot.txId) ?? ZERO
						})),
						asset.taxRegime,
						dates[i]
					).totalNetValue
				: ZERO;

		totals.curveGross[i] = totals.curveGross[i].plus(curveGross);
		totals.curveNet[i] = totals.curveNet[i].plus(curveNet);

		if (latestVal && openLots.length > 0) {
			totals.hasMarketData = true;
			const unitPrice = latestVal.unitPrice;
			const marketTax = estimatePositionTax(
				openLots.map((lot) => ({
					txId: lot.txId,
					date: lot.date,
					remainingCostBasis: lot.costBasis,
					currentValue: lot.quantity.times(unitPrice)
				})),
				asset.taxRegime,
				dates[i]
			);
			const marketGross = openLots.reduce(
				(acc, lot) => acc.plus(lot.quantity.times(unitPrice)),
				ZERO
			);
			totals.marketGross[i] = totals.marketGross[i].plus(marketGross);
			totals.marketNet[i] = totals.marketNet[i].plus(marketTax.totalNetValue);
		} else {
			totals.marketGross[i] = totals.marketGross[i].plus(curveGross);
			totals.marketNet[i] = totals.marketNet[i].plus(curveNet);
		}
	}
}

/**
 * Accumulate daily Bruto & Líquido totals for a Fundo asset.
 */
function accumulateFundDailyValues(
	asset: PerformanceAssetInput,
	valuations: ValuationCursor,
	dates: readonly IsoDate[],
	totals: DailyPortfolioTotals
): void {
	const lotSamples = sampleLotFifoOpenLots(asset.transactions, dates);

	for (let i = 0; i < dates.length; i++) {
		const latestVal = valuations.latestOnOrBefore(dates[i]);
		const openLots = lotSamples[i];
		if (openLots.length === 0) continue;

		const unitPrice = latestVal ? latestVal.unitPrice : null;
		if (unitPrice !== null) totals.hasMarketData = true;

		let gross = ZERO;
		const taxInputs = openLots.map((lot) => {
			const val = unitPrice ? lot.quantity.times(unitPrice) : lot.costBasis;
			gross = gross.plus(val);
			return {
				txId: lot.txId,
				date: lot.date,
				remainingCostBasis: lot.costBasis,
				currentValue: val,
				taxAlreadyPaid: lot.taxAlreadyPaid
			};
		});
		const net = estimatePositionTax(taxInputs, asset.taxRegime, dates[i]).totalNetValue;

		totals.curveGross[i] = totals.curveGross[i].plus(gross);
		totals.curveNet[i] = totals.curveNet[i].plus(net);
		totals.marketGross[i] = totals.marketGross[i].plus(gross);
		totals.marketNet[i] = totals.marketNet[i].plus(net);
	}
}

/**
 * Accumulate daily Bruto & Líquido totals for FII, ETF, and Ação assets.
 */
function accumulateVariableDailyValues(
	asset: PerformanceAssetInput,
	valuations: ValuationCursor,
	dates: readonly IsoDate[],
	totals: DailyPortfolioTotals
): void {
	const states = sampleWeightedAverageStates(asset.transactions, dates);
	const splitEvents = asset.transactions
		.filter((tx) => tx.type === 'SPLIT' && tx.splitRatio)
		.sort((a, b) => a.date.localeCompare(b.date));

	for (let i = 0; i < dates.length; i++) {
		const latestVal = valuations.latestOnOrBefore(dates[i]);
		const state = states[i];
		if (state.openQuantity.lte(ZERO)) continue;

		let gross: Decimal;
		if (latestVal) {
			totals.hasMarketData = true;
			const adjustedPrice = adjustQuoteForSubsequentSplits(latestVal, splitEvents, dates[i]);
			gross = state.openQuantity.times(adjustedPrice);
		} else {
			gross = state.remainingCostBasis;
		}

		const net = estimatePositionTax(
			[
				{
					txId: 0,
					date: state.firstBuyDate ?? dates[i],
					remainingCostBasis: state.remainingCostBasis,
					currentValue: gross
				}
			],
			asset.taxRegime,
			dates[i]
		).totalNetValue;

		totals.curveGross[i] = totals.curveGross[i].plus(gross);
		totals.curveNet[i] = totals.curveNet[i].plus(net);
		totals.marketGross[i] = totals.marketGross[i].plus(gross);
		totals.marketNet[i] = totals.marketNet[i].plus(net);
	}
}

/**
 * Monotonic forward cursor over sorted market valuation snapshots so daily
 * timeline passes resolve the latest snapshot on or before each date in O(1) amortized time.
 */
class ValuationCursor {
	private readonly sorted: readonly MarketValuationSnapshot[];
	private idx = -1;

	/**
	 * Sort market valuation snapshots ascending by date.
	 */
	public constructor(valuations: readonly MarketValuationSnapshot[]) {
		this.sorted = [...valuations].sort((a, b) => a.date.localeCompare(b.date));
	}

	/**
	 * Advance the cursor to the latest valuation snapshot on or before `targetDate`.
	 */
	public latestOnOrBefore(targetDate: string): MarketValuationSnapshot | null {
		while (this.idx + 1 < this.sorted.length && this.sorted[this.idx + 1].date <= targetDate) {
			this.idx += 1;
		}
		return this.idx >= 0 ? this.sorted[this.idx] : null;
	}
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

/**
 * Downsample a performance series when its timeline exceeds `DOWNSAMPLE_THRESHOLD`.
 */
function downsamplePerformanceSeries<B extends BenchmarkSeriesResult>(
	series: PortfolioPerformanceSeries<B>,
	keepIndices = computeDownsampleIndices(series.dates)
): PortfolioPerformanceSeries<B> {
	if (!keepIndices) return series;

	return {
		dates: pickIndices(series.dates, keepIndices),
		curveGrossLevels: pickIndices(series.curveGrossLevels, keepIndices),
		curveNetLevels: pickIndices(series.curveNetLevels, keepIndices),
		marketGrossLevels: pickIndices(series.marketGrossLevels, keepIndices),
		marketNetLevels: pickIndices(series.marketNetLevels, keepIndices),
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
function downsampleComparisonSeries(series: PortfolioComparisonSeries): PortfolioComparisonSeries {
	const keepIndices = computeDownsampleIndices(series.dates);
	if (!keepIndices) return series;

	const base = downsamplePerformanceSeries(series, keepIndices);
	return {
		...base,
		curveGrossValues: pickIndices(series.curveGrossValues, keepIndices),
		curveNetValues: pickIndices(series.curveNetValues, keepIndices),
		marketGrossValues: pickIndices(series.marketGrossValues, keepIndices),
		marketNetValues: pickIndices(series.marketNetValues, keepIndices),
		cumulativeInvestedGross: pickIndices(series.cumulativeInvestedGross, keepIndices),
		cumulativeInvestedNet: pickIndices(series.cumulativeInvestedNet, keepIndices),
		benchmarks: base.benchmarks.map((bench) => ({
			...bench,
			shadowGrossValues: bench.hasData ? pickIndices(bench.shadowGrossValues, keepIndices) : [],
			shadowNetValues: bench.hasData ? pickIndices(bench.shadowNetValues, keepIndices) : []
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
