/**
 * Shared multi-asset portfolio performance, TWR, and Shadow Portfolio comparison contracts.
 */
import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import type { AssetHistoryInput } from '../assets/types';
import type { BenchmarkDefinition, BenchmarkSeriesResult } from '../benchmarks';
import type { MarketData } from '../market-data';
import type { GrossNet, ValuationTracks } from '../valuation';

export interface PortfolioPerformanceParams {
	assets: readonly AssetHistoryInput[];
	asOfDate: IsoDate;
	marketData?: MarketData;
	marketBenchmarks?: readonly BenchmarkDefinition[];
}

export interface PortfolioPerformanceSeries<
	B extends BenchmarkSeriesResult = BenchmarkSeriesResult
> {
	dates: IsoDate[];
	levels: ValuationTracks<Decimal[]>;
	hasMarketData: boolean;
	isPortfolioEstimated: boolean;
	benchmarks: B[];
}

export interface ShadowPortfolioSeries {
	values: Decimal[];
	profit: Decimal | null;
}

export interface BenchmarkComparisonSeries extends BenchmarkSeriesResult {
	shadow: GrossNet<ShadowPortfolioSeries>;
}

export interface PortfolioComparisonSeries extends PortfolioPerformanceSeries<BenchmarkComparisonSeries> {
	values: ValuationTracks<Decimal[]>;
	cumulativeInvested: GrossNet<Decimal[]>;
}

export interface DailyPortfolioTotals {
	values: ValuationTracks<Decimal[]>;
	cashIn: Decimal[];
	cashOut: GrossNet<Decimal[]>;
	hasMarketData: boolean;
	isPortfolioEstimated: boolean;
}

export interface DailyPortfolioState {
	dates: IsoDate[];
	totals: DailyPortfolioTotals;
	levels: ValuationTracks<Decimal[]>;
	benchmarks: BenchmarkSeriesResult[];
}
