/**
 * Server-side portfolio comparison service feeding `/investments/compare`.
 *
 * Derives filter facets across all user assets, narrows assets by the active
 * `AssetFilter`, and computes daily TWR and counterfactual Shadow Portfolio
 * series against built-in BCB rates and tenant-owned market benchmarks.
 */
import type { AssetHistoryInput } from '#lib/finance/assets/types';
import type { MarketBenchmarkId } from '#lib/finance/interfaces';
import { calculatePortfolioComparison } from '#lib/finance/portfolio/comparison';
import type { PortfolioComparisonSeries } from '#lib/finance/portfolio/types';
import type { UserDb } from '#lib/server/db';
import {
	type AssetEvaluationError,
	evaluatePortfolioAssets,
	partitionEvaluatedAssets
} from '#lib/server/portfolio/evaluator';
import { toAssetHistoryInput } from '#lib/server/portfolio/loader';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
import { listMarketBenchmarks } from '#lib/server/quotes/benchmarks';
import {
	type AssetFilter,
	type AssetFilterFacets,
	deriveAssetFilterFacets,
	type FilterableAsset,
	matchesAssetFilter
} from '#lib/utils/asset-filter';
import { getTodayIsoDate, type IsoDate } from '#lib/utils/date';

export interface PortfolioComparisonPageData {
	asOfDate: IsoDate;
	filter: AssetFilter;
	facets: AssetFilterFacets;
	totalAssetCount: number;
	matchedAssetCount: number;
	marketBenchmarks: MarketBenchmarkId[];
	comparison: PortfolioComparisonSeries | null;
	evaluationErrors: AssetEvaluationError[];
}

/**
 * Evaluate all portfolio assets, compute available filter facets, and run the
 * TWR + Shadow Portfolio comparison engine for assets matching `filter`.
 */
export function getPortfolioComparison(
	ctx: UserDb,
	filter: AssetFilter,
	asOfDate = getTodayIsoDate()
): PortfolioComparisonPageData {
	const marketProvider = new MarketDataProvider(ctx);
	const { evaluated, evaluationErrors } = partitionEvaluatedAssets(
		evaluatePortfolioAssets(ctx, asOfDate, marketProvider)
	);

	const filterableAssets: FilterableAsset[] = [];
	const matchedPerfAssets: AssetHistoryInput[] = [];

	for (const { loaded } of evaluated) {
		const { asset, terms } = loaded;
		const filterable: FilterableAsset = {
			name: asset.name,
			ticker: asset.ticker,
			assetClass: asset.assetClass,
			rfType: asset.rfType,
			indexer: terms?.indexer ?? null
		};
		filterableAssets.push(filterable);

		if (matchesAssetFilter(filterable, filter)) {
			matchedPerfAssets.push(toAssetHistoryInput(loaded));
		}
	}

	const facets = deriveAssetFilterFacets(filterableAssets);
	const comparison =
		matchedPerfAssets.length > 0
			? calculatePortfolioComparison({
					assets: matchedPerfAssets,
					asOfDate,
					marketData: marketProvider.getAllRates(),
					marketBenchmarks: marketProvider.getMarketBenchmarkDefinitions()
				})
			: null;

	return {
		asOfDate,
		filter,
		facets,
		totalAssetCount: filterableAssets.length,
		matchedAssetCount: matchedPerfAssets.length,
		marketBenchmarks: listMarketBenchmarks(ctx),
		comparison,
		evaluationErrors
	};
}
