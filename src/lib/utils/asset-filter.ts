/**
 * Composable multi-select asset filtering, facet derivation, and URL query
 * serialization helpers shared across `/investments/assets` and `/investments/compare`.
 */
import type { AssetClass, Indexer, RfType } from '#lib/finance/interfaces';
import { ASSET_CLASS_OPTIONS, INDEXER_OPTIONS, RF_TYPE_OPTIONS } from '#lib/finance/labels';

export interface AssetFilter {
	assetClasses: AssetClass[];
	rfTypes: RfType[];
	indexers: Indexer[];
	query: string;
}

export interface FilterableAsset {
	name: string;
	ticker: string | null;
	assetClass: AssetClass;
	rfType: RfType | null;
	indexer: Indexer | null;
}

export interface FacetOption<T extends string> {
	value: T;
	count: number;
}

export interface AssetFilterFacets {
	assetClasses: Array<FacetOption<AssetClass>>;
	rfTypes: Array<FacetOption<RfType>>;
	indexers: Array<FacetOption<Indexer>>;
}

export const EMPTY_ASSET_FILTER: AssetFilter = {
	assetClasses: [],
	rfTypes: [],
	indexers: [],
	query: ''
};

/**
 * Return `true` when any asset-class, RF-type, or indexer facet filter is active.
 */
export function hasFacetFilters(filter: AssetFilter): boolean {
	return filter.assetClasses.length > 0 || hasRfSubFilters(filter);
}

/**
 * Return `true` when no asset-class, RF-type, indexer, or search-query filters are active.
 */
export function isAssetFilterEmpty(filter: AssetFilter): boolean {
	return !hasFacetFilters(filter) && filter.query.trim().length === 0;
}

/**
 * Return `true` when at least one Renda Fixa sub-filter (`rfTypes` or `indexers`) is active.
 */
export function hasRfSubFilters(filter: AssetFilter): boolean {
	return filter.rfTypes.length > 0 || filter.indexers.length > 0;
}

/**
 * Evaluate whether `item` satisfies `filter` across text query and facet selections.
 *
 * When RF sub-filters are active alongside explicit non-RF classes in `assetClasses`,
 * non-RF assets remain included while `RENDA_FIXA` assets are narrowed by the RF sub-filters.
 * When `assetClasses` is empty and RF sub-filters are active, only matching `RENDA_FIXA` assets pass.
 */
export function matchesAssetFilter(item: FilterableAsset, filter: AssetFilter): boolean {
	if (!matchesQuery(item, filter.query)) {
		return false;
	}
	if (filter.assetClasses.length > 0 && !filter.assetClasses.includes(item.assetClass)) {
		return false;
	}
	if (!hasRfSubFilters(filter)) {
		return true;
	}
	if (item.assetClass !== 'RENDA_FIXA') {
		return filter.assetClasses.length > 0;
	}
	if (
		filter.rfTypes.length > 0 &&
		(item.rfType === null || !filter.rfTypes.includes(item.rfType))
	) {
		return false;
	}
	if (
		filter.indexers.length > 0 &&
		(item.indexer === null || !filter.indexers.includes(item.indexer))
	) {
		return false;
	}
	return true;
}

/**
 * Derive non-zero asset-class, RF-type, and indexer facet counts in canonical option order.
 */
export function deriveAssetFilterFacets(items: readonly FilterableAsset[]): AssetFilterFacets {
	const classCounts = new Map<AssetClass, number>();
	const rfTypeCounts = new Map<RfType, number>();
	const indexerCounts = new Map<Indexer, number>();

	for (const item of items) {
		incrementCount(classCounts, item.assetClass);
		if (item.assetClass === 'RENDA_FIXA') {
			if (item.rfType !== null) incrementCount(rfTypeCounts, item.rfType);
			if (item.indexer !== null) incrementCount(indexerCounts, item.indexer);
		}
	}

	return {
		assetClasses: buildFacetOptions(ASSET_CLASS_OPTIONS, classCounts),
		rfTypes: buildFacetOptions(RF_TYPE_OPTIONS, rfTypeCounts),
		indexers: buildFacetOptions(INDEXER_OPTIONS, indexerCounts)
	};
}

/**
 * Parse `class`, `rfType`, `indexer`, and `q` query parameters into a normalized `AssetFilter`,
 * deduplicating values, preserving canonical option order, and ignoring unknown tokens.
 */
export function parseAssetFilterParams(searchParams: URLSearchParams): AssetFilter {
	return {
		assetClasses: parseEnumList(searchParams, 'class', ASSET_CLASS_OPTIONS),
		rfTypes: parseEnumList(searchParams, 'rfType', RF_TYPE_OPTIONS),
		indexers: parseEnumList(searchParams, 'indexer', INDEXER_OPTIONS),
		query: searchParams.get('q')?.trim() ?? ''
	};
}

/**
 * Serialize active `AssetFilter` selections into `URLSearchParams` using repeated keys.
 */
export function serializeAssetFilterParams(filter: AssetFilter): URLSearchParams {
	const params = new URLSearchParams();
	for (const cls of filter.assetClasses) {
		params.append('class', cls);
	}
	for (const rfType of filter.rfTypes) {
		params.append('rfType', rfType);
	}
	for (const indexer of filter.indexers) {
		params.append('indexer', indexer);
	}
	const trimmedQuery = filter.query.trim();
	if (trimmedQuery) {
		params.set('q', trimmedQuery);
	}
	return params;
}

/**
 * Increment a frequency counter in `counts` for `key`.
 */
function incrementCount<T>(counts: Map<T, number>, key: T): void {
	counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Materialize non-zero facet options following `order`.
 */
function buildFacetOptions<T extends string>(
	order: readonly T[],
	counts: ReadonlyMap<T, number>
): Array<FacetOption<T>> {
	const options: Array<FacetOption<T>> = [];
	for (const value of order) {
		const count = counts.get(value) ?? 0;
		if (count > 0) {
			options.push({ value, count });
		}
	}
	return options;
}

/**
 * Extract valid enum values for `key` from `searchParams` (supports repeated and comma-separated values).
 */
function parseEnumList<T extends string>(
	searchParams: URLSearchParams,
	key: string,
	allowed: readonly T[]
): T[] {
	const tokens = new Set(
		searchParams
			.getAll(key)
			.flatMap((raw) => raw.split(','))
			.map((token) => token.trim().toUpperCase())
			.filter(Boolean)
	);
	return allowed.filter((candidate) => tokens.has(candidate));
}

/**
 * Evaluate whether `item` matches all whitespace-separated tokens in `query`
 * (case- and accent-insensitive) across asset name and ticker.
 */
function matchesQuery(item: FilterableAsset, query: string): boolean {
	const normalizedQuery = normalizeSearchText(query);
	if (!normalizedQuery) {
		return true;
	}

	const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
	if (tokens.length === 0) {
		return true;
	}

	const haystack = normalizeSearchText([item.name, item.ticker].filter(Boolean).join(' '));
	return tokens.every((token) => haystack.includes(token));
}

/**
 * Normalize text for accent- and case-insensitive substring matching.
 */
function normalizeSearchText(text: string): string {
	return text
		.normalize('NFD')
		.replaceAll(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}
