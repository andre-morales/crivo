import { describe, expect, it } from 'vitest';
import {
	deriveAssetFilterFacets,
	EMPTY_ASSET_FILTER,
	type FilterableAsset,
	hasRfSubFilters,
	isAssetFilterEmpty,
	matchesAssetFilter,
	parseAssetFilterParams,
	serializeAssetFilterParams
} from './asset-filter';

const SAMPLE_ASSETS: readonly FilterableAsset[] = [
	{ assetClass: 'RENDA_FIXA', rfType: 'CDB', indexer: 'CDI_PCT' },
	{ assetClass: 'RENDA_FIXA', rfType: 'CRI', indexer: 'IPCA_PLUS' },
	{ assetClass: 'RENDA_FIXA', rfType: 'CRA', indexer: 'IPCA_PLUS' },
	{ assetClass: 'RENDA_FIXA', rfType: 'TESOURO', indexer: 'PRE' },
	{ assetClass: 'RENDA_FIXA', rfType: null, indexer: null },
	{ assetClass: 'FII', rfType: null, indexer: null },
	{ assetClass: 'ETF', rfType: null, indexer: null },
	{ assetClass: 'ACAO', rfType: null, indexer: null }
];

describe('isAssetFilterEmpty & hasRfSubFilters', () => {
	it('distinguishes empty, class-only, and RF sub-filter states', () => {
		expect(isAssetFilterEmpty(EMPTY_ASSET_FILTER)).toBe(true);
		expect(hasRfSubFilters(EMPTY_ASSET_FILTER)).toBe(false);

		const classOnly = { assetClasses: ['FII' as const], rfTypes: [], indexers: [] };
		expect(isAssetFilterEmpty(classOnly)).toBe(false);
		expect(hasRfSubFilters(classOnly)).toBe(false);

		const rfTypeOnly = { assetClasses: [], rfTypes: ['CRI' as const], indexers: [] };
		expect(isAssetFilterEmpty(rfTypeOnly)).toBe(false);
		expect(hasRfSubFilters(rfTypeOnly)).toBe(true);

		const indexerOnly = { assetClasses: [], rfTypes: [], indexers: ['IPCA_PLUS' as const] };
		expect(isAssetFilterEmpty(indexerOnly)).toBe(false);
		expect(hasRfSubFilters(indexerOnly)).toBe(true);
	});
});

describe('matchesAssetFilter', () => {
	it('matches all assets when filter is empty', () => {
		const matched = SAMPLE_ASSETS.filter((item) => matchesAssetFilter(item, EMPTY_ASSET_FILTER));
		expect(matched).toHaveLength(SAMPLE_ASSETS.length);
	});

	it('filters by single and multiple asset classes', () => {
		const fiiOnly = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, { assetClasses: ['FII'], rfTypes: [], indexers: [] })
		);
		expect(fiiOnly).toEqual([{ assetClass: 'FII', rfType: null, indexer: null }]);

		const fiiAndEtf = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, { assetClasses: ['FII', 'ETF'], rfTypes: [], indexers: [] })
		);
		expect(fiiAndEtf).toEqual([
			{ assetClass: 'FII', rfType: null, indexer: null },
			{ assetClass: 'ETF', rfType: null, indexer: null }
		]);
	});

	it('intersects rfTypes and indexers on Renda Fixa and excludes non-RF when assetClasses is empty', () => {
		const ipcaCri = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, {
				assetClasses: [],
				rfTypes: ['CRI', 'CDB'],
				indexers: ['IPCA_PLUS']
			})
		);
		expect(ipcaCri).toEqual([{ assetClass: 'RENDA_FIXA', rfType: 'CRI', indexer: 'IPCA_PLUS' }]);
	});

	it('keeps selected non-RF classes while narrowing Renda Fixa by RF sub-filters', () => {
		const mixed = SAMPLE_ASSETS.filter((item) =>
			matchesAssetFilter(item, {
				assetClasses: ['RENDA_FIXA', 'FII'],
				rfTypes: ['CRI'],
				indexers: []
			})
		);
		expect(mixed).toEqual([
			{ assetClass: 'RENDA_FIXA', rfType: 'CRI', indexer: 'IPCA_PLUS' },
			{ assetClass: 'FII', rfType: null, indexer: null }
		]);
	});

	it('excludes Renda Fixa items missing rfType or indexer when sub-filters are active', () => {
		const nullFieldsItem: FilterableAsset = {
			assetClass: 'RENDA_FIXA',
			rfType: null,
			indexer: null
		};
		expect(
			matchesAssetFilter(nullFieldsItem, {
				assetClasses: ['RENDA_FIXA'],
				rfTypes: ['CDB'],
				indexers: []
			})
		).toBe(false);
		expect(
			matchesAssetFilter(nullFieldsItem, {
				assetClasses: ['RENDA_FIXA'],
				rfTypes: [],
				indexers: ['PRE']
			})
		).toBe(false);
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
	it('round-trips empty and multi-select filters cleanly', () => {
		const emptyParams = serializeAssetFilterParams(EMPTY_ASSET_FILTER);
		expect(emptyParams.toString()).toBe('');
		expect(parseAssetFilterParams(emptyParams)).toEqual(EMPTY_ASSET_FILTER);

		const filter = {
			assetClasses: ['RENDA_FIXA' as const, 'FII' as const],
			rfTypes: ['CRI' as const, 'CRA' as const],
			indexers: ['IPCA_PLUS' as const]
		};
		const serialized = serializeAssetFilterParams(filter);
		expect(parseAssetFilterParams(serialized)).toEqual(filter);
	});

	it('normalizes comma-separated values, casing, duplicates, order, and drops unknown values', () => {
		const params = new URLSearchParams([
			['class', 'acao, fii'],
			['class', 'INVALID_CLASS'],
			['class', 'FII'],
			['rfType', 'cra,bogus,cdb'],
			['indexer', ' ipca_plus , nope ']
		]);

		expect(parseAssetFilterParams(params)).toEqual({
			assetClasses: ['FII', 'ACAO'],
			rfTypes: ['CDB', 'CRA'],
			indexers: ['IPCA_PLUS']
		});
	});
});
