/**
 * Server-side consolidated portfolio dashboard service.
 *
 * Evaluates all portfolio assets via the shared loader and aggregates
 * portfolio-wide KPIs and allocation breakdowns.
 */
import type Decimal from 'decimal.js';
import type { AssetHistoryInput } from '#lib/finance/assets/types';
import { ZERO } from '#lib/finance/decimal';
import type { AssetClass, Indexer, RfType } from '#lib/finance/interfaces';
import { ASSET_CLASS_LABELS, INDEXER_LABELS, MATURITY_BUCKET_LABELS } from '#lib/finance/labels';
import {
	aggregatePortfolio,
	type AllocationSlice,
	type AssetSnapshot,
	type ConsolidatedPortfolioSummary
} from '#lib/finance/portfolio/aggregate';
import { calculatePortfolioPerformance } from '#lib/finance/portfolio/twr';
import type { PortfolioPerformanceSeries } from '#lib/finance/portfolio/types';
import type { UserDb } from '#lib/server/db';
import {
	type AssetEvaluationError,
	type CompletePositionMetrics,
	evaluatePortfolioAssets,
	partitionEvaluatedAssets
} from '#lib/server/portfolio/evaluator';
import { type LoadedAsset, toAssetHistoryInput } from '#lib/server/portfolio/loader';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
import { getUiState } from '#lib/server/ui-state';
import { getTodayIsoDate, type IsoDate } from '#lib/utils/date';

export type DashboardAllocationSlice<K extends string = string> = AllocationSlice<K> & {
	label: string;
};

export interface DashboardPositionRow {
	id: number;
	name: string;
	ticker: string | null;
	brokerName: string | null;
	assetClass: AssetClass;
	rfType: RfType | null;
	indexer: Indexer | null;
	rate: Decimal | null;
	maturityDate: IsoDate | null;
	curve: {
		grossValue: Decimal;
		netValue: Decimal;
		totalReturnGross: Decimal;
		totalReturnPercentGross: Decimal | null;
		totalReturnNet: Decimal;
	};
	market: { grossValue: Decimal; netValue: Decimal } | null;
	portfolioShare: Decimal;
	isEstimated: boolean;
}

export interface DashboardSummary extends Omit<
	ConsolidatedPortfolioSummary,
	'byAssetClass' | 'byIndexer' | 'byMaturity'
> {
	byAssetClass: DashboardAllocationSlice[];
	byIndexer: DashboardAllocationSlice[];
	byMaturity: DashboardAllocationSlice[];
	openPositions: DashboardPositionRow[];
	performance: PortfolioPerformanceSeries | null;
	evaluationErrors: AssetEvaluationError[];
}

/**
 * Evaluate all portfolio assets as of `asOfDate` and return consolidated KPIs,
 * allocation breakdowns, and open position summaries for the Dashboard.
 */
export function getPortfolioDashboard(ctx: UserDb, asOfDate = getTodayIsoDate()): DashboardSummary {
	const marketProvider = new MarketDataProvider(ctx);
	const { evaluated, evaluationErrors } = partitionEvaluatedAssets(
		evaluatePortfolioAssets(ctx, asOfDate, marketProvider)
	);
	const snapshots: AssetSnapshot[] = [];
	const perfAssets: AssetHistoryInput[] = [];
	const openRows: DashboardPositionRow[] = [];

	for (const { loaded, metrics } of evaluated) {
		const mapped = toDashboardEntry(loaded, metrics);
		snapshots.push(mapped.snapshot);
		perfAssets.push(toAssetHistoryInput(loaded));
		if (mapped.openRow) {
			openRows.push(mapped.openRow);
		}
	}

	const summary = aggregatePortfolio(snapshots, asOfDate);
	const dashboardSymbols = new Set(getUiState(ctx, 'dashboard.marketBenchmarks'));
	const marketBenchmarks = marketProvider.getMarketBenchmarkDefinitions(dashboardSymbols);
	const performance =
		perfAssets.length > 0
			? calculatePortfolioPerformance({
					assets: perfAssets,
					asOfDate,
					marketData: marketProvider.getAllRates(),
					marketBenchmarks
				})
			: null;
	const openPositions = openRows.sort((a, b) => b.curve.grossValue.comparedTo(a.curve.grossValue));

	return {
		...summary,
		byAssetClass: labelSlices(summary.byAssetClass, ASSET_CLASS_LABELS),
		byIndexer: labelSlices(summary.byIndexer, INDEXER_LABELS),
		byMaturity: labelSlices(summary.byMaturity, MATURITY_BUCKET_LABELS),
		openPositions,
		performance,
		evaluationErrors
	};
}

/**
 * Map normalized asset metrics into a portfolio snapshot and optional open-position row.
 */
function toDashboardEntry(
	loaded: LoadedAsset,
	metrics: CompletePositionMetrics
): {
	snapshot: AssetSnapshot;
	openRow: DashboardPositionRow | null;
} {
	const { asset, terms, brokerName, transactions: assetTxs } = loaded;

	return {
		snapshot: {
			assetId: asset.id,
			assetClass: asset.assetClass,
			rfType: asset.rfType,
			indexer: terms?.indexer ?? null,
			maturityDate: terms?.maturityDate ?? null,
			isOpen: metrics.isOpen,
			isEstimated: metrics.isEstimated,
			totalInvested: metrics.totalInvested,
			remainingCostBasis: metrics.remainingCostBasis,
			totalCouponsNet: metrics.totalIncomeNet,
			totalAmortizationsNet: metrics.totalAmortizationsNet,
			totalSalesNet: metrics.totalSalesNet,
			totalCashReceivedNet: metrics.totalCashReceivedNet,
			curve: {
				grossValue: metrics.curve.grossValue,
				estimatedIr: metrics.curve.estimatedIr,
				netValue: metrics.curve.netValue
			},
			market: metrics.market,
			transactions: assetTxs
		},
		openRow: metrics.isOpen
			? {
					id: asset.id,
					name: asset.name,
					ticker: asset.ticker,
					brokerName,
					assetClass: asset.assetClass,
					rfType: asset.rfType,
					indexer: terms?.indexer ?? null,
					rate: terms?.rate ?? null,
					maturityDate: terms?.maturityDate ?? null,
					curve: {
						grossValue: metrics.curve.grossValue,
						netValue: metrics.curve.netValue,
						totalReturnGross: metrics.curve.totalReturnGross,
						totalReturnPercentGross: metrics.curve.totalReturnPercentGross,
						totalReturnNet: metrics.curve.totalReturnNet
					},
					market: metrics.market
						? {
								grossValue: metrics.market.grossValue,
								netValue: metrics.market.netValue
							}
						: null,
					portfolioShare: metrics.portfolioShare ?? ZERO,
					isEstimated: metrics.isEstimated
				}
			: null
	};
}

/**
 * Attach human-readable labels to allocation slices.
 */
function labelSlices<K extends string>(
	slices: ReadonlyArray<AllocationSlice<K>>,
	labels: Record<K, string>
): DashboardAllocationSlice[] {
	return slices.map((slice) => ({ ...slice, label: labels[slice.key] }));
}
