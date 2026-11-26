/**
 * Server-side consolidated portfolio dashboard service.
 *
 * Evaluates all portfolio assets via the shared loader and aggregates
 * portfolio-wide KPIs and allocation breakdowns.
 */
import type Decimal from 'decimal.js';
import { ZERO } from '#lib/finance/decimal';
import {
	ASSET_CLASS_LABELS,
	INDEXER_LABELS,
	MATURITY_BUCKET_LABELS,
	resolveAnniversaryConfig
} from '#lib/finance/labels';
import {
	calculatePortfolioPerformance,
	type PerformanceAssetInput,
	type PortfolioPerformanceSeries
} from '#lib/finance/performance';
import {
	aggregatePortfolio,
	type AllocationSlice,
	type ConsolidatedPortfolioSummary,
	type PortfolioAssetSnapshot
} from '#lib/finance/portfolio';
import type { CrivoDb } from '#lib/server/db';
import type { AssetClass, Indexer, RfType } from '#lib/server/db/schema';
import {
	evaluatePortfolioAssets,
	type LoadedPortfolioAsset,
	loadMarketDataContext,
	type NormalizedPositionMetrics
} from '#lib/server/portfolio/loader';
import { getTodayIsoDate } from '#lib/utils/date';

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
	rate: string | null;
	maturityDate: string | null;
	curveGross: Decimal;
	curveNet: Decimal;
	marketGross: Decimal | null;
	marketNet: Decimal | null;
	totalReturnCurve: Decimal;
	totalReturnPercentCurve: Decimal | null;
	netTotalReturnCurve: Decimal;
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
	evaluationErrors: Array<{ assetId: number; assetName: string; error: string }>;
}

/**
 * Evaluate all portfolio assets as of `asOfDate` and return consolidated KPIs,
 * allocation breakdowns, and open position summaries for the Dashboard.
 */
export function getPortfolioDashboard(db: CrivoDb, asOfDate = getTodayIsoDate()): DashboardSummary {
	const results = evaluatePortfolioAssets(db, asOfDate);
	const snapshots: PortfolioAssetSnapshot[] = [];
	const perfAssets: PerformanceAssetInput[] = [];
	const openRows: Array<Omit<DashboardPositionRow, 'portfolioShare'>> = [];
	const evaluationErrors: Array<{ assetId: number; assetName: string; error: string }> = [];

	for (const result of results) {
		if (!result.ok) {
			evaluationErrors.push({
				assetId: result.loaded.asset.id,
				assetName: result.loaded.asset.name,
				error: result.error
			});
			continue;
		}
		const mapped = toDashboardEntry(result.loaded, result.metrics);
		snapshots.push(mapped.snapshot);
		perfAssets.push(toPerformanceAssetInput(result.loaded));
		if (mapped.openRow) {
			openRows.push(mapped.openRow);
		}
	}

	const summary = aggregatePortfolio(snapshots, asOfDate);
	const marketData = loadMarketDataContext(db);
	const performance =
		perfAssets.length > 0
			? calculatePortfolioPerformance({
					assets: perfAssets,
					asOfDate,
					indexRates: marketData.indexRates,
					assumptions: marketData.assumptions,
					benchmarkPrices: marketData.benchmarkPrices
				})
			: null;
	const openPositions = openRows
		.sort((a, b) => b.curveGross.comparedTo(a.curveGross))
		.map((row) => ({
			...row,
			portfolioShare: summary.curveGrossValue.gt(ZERO)
				? row.curveGross.div(summary.curveGrossValue)
				: ZERO
		}));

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
 * Map a loaded portfolio asset into the pure PerformanceAssetInput structure.
 */
function toPerformanceAssetInput(loaded: LoadedPortfolioAsset): PerformanceAssetInput {
	const { asset, terms, transactions, valuations } = loaded;
	const resolvedTerms =
		asset.assetClass === 'RENDA_FIXA' && terms
			? (() => {
					const ann = resolveAnniversaryConfig({
						rfType: asset.rfType,
						indexer: terms.indexer,
						anniversaryDayOverride: terms.anniversaryDay,
						issueDate: terms.issueDate
					});
					return {
						indexer: terms.indexer,
						rate: terms.rate,
						indexLagMonths: terms.indexLagMonths,
						anniversaryDay: ann.anniversaryDay,
						useLotDateAnniversary: ann.useLotDateAnniversary
					};
				})()
			: null;

	return {
		assetId: asset.id,
		assetClass: asset.assetClass,
		taxRegime: asset.taxRegime,
		terms: resolvedTerms,
		transactions,
		marketValuations: valuations
	};
}

/**
 * Map normalized asset metrics into a portfolio snapshot and optional open-position row.
 */
function toDashboardEntry(
	loaded: LoadedPortfolioAsset,
	metrics: NormalizedPositionMetrics
): {
	snapshot: PortfolioAssetSnapshot;
	openRow: Omit<DashboardPositionRow, 'portfolioShare'> | null;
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
			curveGrossValue: metrics.grossValue,
			curveEstimatedIr: metrics.estimatedIr,
			curveNetValue: metrics.netValue,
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
					curveGross: metrics.grossValue,
					curveNet: metrics.netValue,
					marketGross: metrics.market?.grossValue ?? null,
					marketNet: metrics.market?.netValue ?? null,
					totalReturnCurve: metrics.totalReturnGross,
					totalReturnPercentCurve: metrics.totalReturnPercentGross,
					netTotalReturnCurve: metrics.totalReturnNet,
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
