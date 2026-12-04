/**
 * Shared public and internal types for the portfolio performance,
 * Shadow Portfolio comparison, and daily asset cursor engines.
 */
import type Decimal from 'decimal.js';
import type { AssetClass, TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import type { BenchmarkDefinition, BenchmarkSeriesResult } from '../benchmarks';
import type { FixedIncomeTermsInput } from '../fixed-income/curve';
import type { LedgerTransaction } from '../ledger/core';
import type { MarketData } from '../market-data';
import type { MarketValuationSnapshot } from '../valuation';

export interface PerformanceAssetInput {
	assetId: number;
	assetClass: AssetClass;
	taxRegime: TaxRegime;
	terms: FixedIncomeTermsInput | null;
	transactions: readonly LedgerTransaction[];
	marketValuations: readonly MarketValuationSnapshot[];
}

export interface PortfolioPerformanceParams {
	assets: readonly PerformanceAssetInput[];
	asOfDate: IsoDate;
	marketData?: MarketData;
	marketBenchmarks?: readonly BenchmarkDefinition[];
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

export interface GrossNetValue {
	gross: Decimal;
	net: Decimal;
}

export interface DailyAssetValuation {
	curve: GrossNetValue;
	market: GrossNetValue;
	hasMarketData: boolean;
	isEstimated: boolean;
}

export interface AssetDailyCursor {
	sampleAt: (date: IsoDate) => DailyAssetValuation | null;
}

export interface DailyPortfolioTotals {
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

export interface DailyPortfolioState {
	dates: IsoDate[];
	totals: DailyPortfolioTotals;
	curveGrossLevels: Decimal[];
	curveNetLevels: Decimal[];
	marketGrossLevels: Decimal[];
	marketNetLevels: Decimal[];
	benchmarks: BenchmarkSeriesResult[];
}
