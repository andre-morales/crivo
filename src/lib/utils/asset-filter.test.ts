import { describe, expect, it } from 'vitest';
import {
	deriveAssetFilterFacets,
	EMPTY_ASSET_FILTER,
	type FilterableAsset,
	hasFacetFilters,
	hasRfSubFilters,
	isAssetFilterEmpty,
	matchesAssetFilter,
	parseAssetFilterParams,
	serializeAssetFilterParams
} from './asset-filter';

const SAMPLE_ASSETS: readonly FilterableAsset[] = [
	{
		name: 'CDB 110% CDI',
		ticker: null,
		assetClass: 'RENDA_FIXA',
		rfType: 'CDB',
		indexer: 'CDI_PCT'
	},
	{
		name: 'CRI Teste IPCA+',
		ticker: null,
		assetClass: 'RENDA_FIXA',
		rfType: 'CRI',
		indexer: 'IPCA_PLUS'
	},
	{
		name: 'CRA Agro IPCA+',
		ticker: null,
		assetClass: 'RENDA_FIXA',
		rfType: 'CRA',
		indexer: 'IPCA_PLUS'
	},
	{
		name: 'Tesouro Prefixado 2029',
		ticker: null,
		assetClass: 'RENDA_FIXA',
		rfType: 'TESOURO',
		indexer: 'PRE'
	},
	{ name: 'RF Genérico', ticker: null, assetClass: 'RENDA_FIXA', rfType: null, indexer: null },
	{ name: 'HGLG11 Logística', ticker: 'HGLG11.SA', assetClass: 'FII', rfType: null, indexer: null },
	{ name: 'IVVB11 S&P 500', ticker: 'IVVB11.SA', assetClass: 'ETF', rfType: null, indexer: null },
	{
		name: 'Ação Itaú Unibanco',
		ticker: 'ITUB4.SA',
		assetClass: 'ACAO',
		rfType: null,
		indexer: null
	}
];

describe('isAssetFilterEmpty, hasFacetFilters & hasRfSubFilters', () => {
	it('distinguishes empty, whitespace-query, query-only, class-only, and RF sub-filter states', () => {
		expect(isAssetFilterEmpty(EMPTY_ASSET_FILTER)).toBe(true);
		expect(hasFacetFilters(EMPTY_ASSET_FILTER)).toBe(false);
		expect(hasRfSubFilters(EMPTY_ASSET_FILTER)).toBe(false);

		const whitespaceQuery = { ...EMPTY_ASSET_FILTER, query: '   \t\n  ' };
		expect(isAssetFilterEmpty(whitespaceQuery)).toBe(true);
		expect(hasFacetFilters(whitespaceQuery)).toBe(false);
		expect(hasRfSubFilters(whitespaceQuery)).toBe(false);

		const queryOnly = { ...EMPTY_ASSET_FILTER, query: 'itau' };
		expect(isAssetFilterEmpty(queryOnly)).toBe(false);
		expect(hasFacetFilters(queryOnly)).toBe(false);
		expect(hasRfSubFilters(queryOnly)).toBe(false);

		const classOnly = { ...EMPTY_ASSET_FILTER, assetClasses: ['FII' as const] };
		expect(isAssetFilterEmpty(classOnly)).toBe(false);
		expect(hasFacetFilters(classOnly)).toBe(true);
		expect(hasRfSubFilters(classOnly)).toBe(false);

		const rfTypeOnly = { ...EMPTY_ASSET_FILTER, rfTypes: ['CRI' as const] };
		expect(isAssetFilterEmpty(rfTypeOnly)).toBe(false);
		expect(hasFacetFilters(rfTypeOnly)).toBe(true);
		expect(hasRfSubFilters(rfTypeOnly)).toBe(true);

		const indexerOnly = { ...EMPTY_ASSET_FILTER, indexers: ['IPCA_PLUS' as const] };
		expect(isAssetFilterEmpty(indexerOnly)).toBe(false);
		expect(hasFacetFilters(indexerOnly)).toBe(true);
		expect(hasRfSubFilters(indexerOnly)).toBe(true);
	});
});

describe('matchesAssetFilter', () => {
	it('matches all assets when filter is empty or query is whitespace-only', () => {
		const matchedEmpty = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, EMPTY_ASSET_FILTER)
		);
		expect(matchedEmpty).toHaveLength(SAMPLE_ASSETS.length);

		const matchedWhitespace = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: '   \t\n  ' })
		);
		expect(matchedWhitespace).toHaveLength(SAMPLE_ASSETS.length);
	});

	it('filters by single and multiple asset classes', () => {
		const fiiOnly = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, assetClasses: ['FII'] })
		);
		expect(fiiOnly).toEqual([SAMPLE_ASSETS[5]]);

		const fiiAndEtf = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, assetClasses: ['FII', 'ETF'] })
		);
		expect(fiiAndEtf).toEqual([SAMPLE_ASSETS[5], SAMPLE_ASSETS[6]]);
	});

	it('intersects rfTypes and indexers on Renda Fixa and excludes non-RF when assetClasses is empty', () => {
		const ipcaCri = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, {
				assetClasses: [],
				rfTypes: ['CRI', 'CDB'],
				indexers: ['IPCA_PLUS'],
				query: ''
			})
		);
		expect(ipcaCri).toEqual([SAMPLE_ASSETS[1]]);
	});

	it('keeps selected non-RF classes while narrowing Renda Fixa by RF sub-filters', () => {
		const mixed = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, {
				assetClasses: ['RENDA_FIXA', 'FII'],
				rfTypes: ['CRI'],
				indexers: [],
				query: ''
			})
		);
		expect(mixed).toEqual([SAMPLE_ASSETS[1], SAMPLE_ASSETS[5]]);
	});

	it('excludes Renda Fixa items missing rfType or indexer when sub-filters are active', () => {
		const nullFieldsItem: FilterableAsset = {
			name: 'RF Sem Subtipo',
			ticker: null,
			assetClass: 'RENDA_FIXA',
			rfType: null,
			indexer: null
		};
		expect(
			matchesAssetFilter(nullFieldsItem, {
				assetClasses: ['RENDA_FIXA'],
				rfTypes: ['CDB'],
				indexers: [],
				query: ''
			})
		).toBe(false);
		expect(
			matchesAssetFilter(nullFieldsItem, {
				assetClasses: ['RENDA_FIXA'],
				rfTypes: [],
				indexers: ['PRE'],
				query: ''
			})
		).toBe(false);
	});

	it('matches text queries case- and accent-insensitively across name and ticker only', () => {
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'itau' })
			)
		).toEqual([SAMPLE_ASSETS[7]]);
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'acao' })
			)
		).toEqual([SAMPLE_ASSETS[7]]);
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'ITUB4' })
			)
		).toEqual([SAMPLE_ASSETS[7]]);
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'logistica' })
			)
		).toEqual([SAMPLE_ASSETS[5]]);
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'cdb' })
			)
		).toEqual([SAMPLE_ASSETS[0]]);
	});

	it('requires every whitespace-separated token to match across name and ticker', () => {
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'unibanco itub4' })
			)
		).toEqual([SAMPLE_ASSETS[7]]);
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, { ...EMPTY_ASSET_FILTER, query: 'unibanco hglg11' })
			)
		).toEqual([]);
	});

	it('combines text query and facet filters together', () => {
		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, {
					assetClasses: ['RENDA_FIXA'],
					rfTypes: [],
					indexers: ['IPCA_PLUS'],
					query: 'agro'
				})
			)
		).toEqual([SAMPLE_ASSETS[2]]);

		expect(
			SAMPLE_ASSETS.filter((item) =>
				matchesAssetFilter(item, {
					assetClasses: ['FII'],
					rfTypes: [],
					indexers: [],
					query: 'itau'
				})
			)
		).toEqual([]);
	});
});

describe('deriveAssetFilterFacets', () => {
	it('returns canonical order counts and omits zero-count entries', () => {
		expect(deriveAssetFilterFacets(SAMPLE_ASSETS)).toEqual({
			assetClasses: [
				{ value: 'RENDA_FIXA', count: 5 },
				{ value: 'FII', count: 1 },
				{ value: 'ETF', count: 1 },
				{ value: 'ACAO', count: 1 }
			],
			rfTypes: [
				{ value: 'CDB', count: 1 },
				{ value: 'CRI', count: 1 },
				{ value: 'CRA', count: 1 },
				{ value: 'TESOURO', count: 1 }
			],
			indexers: [
				{ value: 'PRE', count: 1 },
				{ value: 'CDI_PCT', count: 1 },
				{ value: 'IPCA_PLUS', count: 2 }
			]
		});
	});

	it('returns empty arrays for empty input', () => {
		expect(deriveAssetFilterFacets([])).toEqual({
			assetClasses: [],
			rfTypes: [],
			indexers: []
		});
	});
});

describe('parseAssetFilterParams & serializeAssetFilterParams', () => {
	it('round-trips empty and multi-select filters with query cleanly', () => {
		const emptyParams = serializeAssetFilterParams(EMPTY_ASSET_FILTER);
		expect(emptyParams.toString()).toBe('');
		expect(parseAssetFilterParams(emptyParams)).toEqual(EMPTY_ASSET_FILTER);

		const whitespaceParams = serializeAssetFilterParams({ ...EMPTY_ASSET_FILTER, query: '   ' });
		expect(whitespaceParams.toString()).toBe('');

		const filter = {
			assetClasses: ['RENDA_FIXA' as const, 'FII' as const],
			rfTypes: ['CRI' as const, 'CRA' as const],
			indexers: ['IPCA_PLUS' as const],
			query: 'ipca'
		};
		const serialized = serializeAssetFilterParams(filter);
		expect(serialized.get('q')).toBe('ipca');
		expect(parseAssetFilterParams(serialized)).toEqual(filter);
	});

	it('normalizes comma-separated values, casing, duplicates, order, trims q, and drops unknown values', () => {
		const params = new URLSearchParams([
			['class', 'acao, fii'],
			['class', 'INVALID_CLASS'],
			['class', 'FII'],
			['rfType', 'cra,bogus,cdb'],
			['indexer', ' ipca_plus , nope '],
			['q', '  itau  ']
		]);

		expect(parseAssetFilterParams(params)).toEqual({
			assetClasses: ['FII', 'ACAO'],
			rfTypes: ['CDB', 'CRA'],
			indexers: ['IPCA_PLUS'],
			query: 'itau'
		});
	});
});
