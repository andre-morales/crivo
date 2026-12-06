<script lang="ts">
	import type { AssetClass, Indexer, RfType } from '#lib/finance/interfaces';
	import {
		ASSET_CLASS_LABELS,
		ASSET_CLASS_OPTIONS,
		INDEXER_LABELS,
		INDEXER_OPTIONS,
		RF_TYPE_LABELS,
		RF_TYPE_OPTIONS
	} from '#lib/finance/labels';
	import {
		type AssetFilter,
		type AssetFilterFacets,
		EMPTY_ASSET_FILTER,
		hasFacetFilters,
		hasRfSubFilters,
		isAssetFilterEmpty
	} from '#lib/utils/asset-filter';

	interface Props {
		facets: AssetFilterFacets;
		value: AssetFilter;
		totalCount: number;
		filteredCount: number;
		onChange: (next: AssetFilter) => void | Promise<void>;
	}

	const { facets, value, totalCount, filteredCount, onChange }: Props = $props();

	const isEmpty = $derived(isAssetFilterEmpty(value));
	const hasFacets = $derived(hasFacetFilters(value));
	const showRfSubRow = $derived(
		(value.assetClasses.includes('RENDA_FIXA') || hasRfSubFilters(value)) &&
			(facets.rfTypes.length > 0 || facets.indexers.length > 0)
	);

	/**
	 * Toggle an asset class selection, clearing Renda Fixa sub-filters when Renda Fixa is deselected.
	 */
	async function toggleClass(cls: AssetClass): Promise<void> {
		const nextClasses = toggleInOrder(value.assetClasses, cls, ASSET_CLASS_OPTIONS);
		const keepRfSubFilters = nextClasses.includes('RENDA_FIXA');
		await onChange({
			assetClasses: nextClasses,
			rfTypes: keepRfSubFilters ? value.rfTypes : [],
			indexers: keepRfSubFilters ? value.indexers : [],
			query: value.query
		});
	}

	/**
	 * Toggle a Renda Fixa instrument subtype selection in canonical order.
	 */
	async function toggleRfType(rfType: RfType): Promise<void> {
		await onChange({
			assetClasses: value.assetClasses,
			rfTypes: toggleInOrder(value.rfTypes, rfType, RF_TYPE_OPTIONS),
			indexers: value.indexers,
			query: value.query
		});
	}

	/**
	 * Toggle a Renda Fixa indexer selection in canonical order.
	 */
	async function toggleIndexer(indexer: Indexer): Promise<void> {
		await onChange({
			assetClasses: value.assetClasses,
			rfTypes: value.rfTypes,
			indexers: toggleInOrder(value.indexers, indexer, INDEXER_OPTIONS),
			query: value.query
		});
	}

	/**
	 * Clear class, RF-type, and indexer facet pills while preserving any active text query.
	 */
	async function clearFacetFilters(): Promise<void> {
		await onChange({ ...EMPTY_ASSET_FILTER, query: value.query });
	}

	/**
	 * Reset all active facet filters and search query.
	 */
	async function clearFilter(): Promise<void> {
		await onChange(EMPTY_ASSET_FILTER);
	}

	/**
	 * Add or remove `target` from `current` while preserving canonical `order`.
	 */
	function toggleInOrder<T extends string>(
		current: readonly T[],
		target: T,
		order: readonly T[]
	): T[] {
		const isSelected = current.includes(target);
		return order.filter((candidate) =>
			candidate === target ? !isSelected : current.includes(candidate)
		);
	}
</script>

<div class="filter-bar">
	<div class="filter-bar__row">
		<div class="pill-group">
			<button
				type="button"
				class="pill"
				class:pill--active={!hasFacets}
				onclick={clearFacetFilters}
			>
				Todos ({totalCount})
			</button>
			{#each facets.assetClasses as opt (opt.value)}
				<button
					type="button"
					class="pill"
					class:pill--active={value.assetClasses.includes(opt.value)}
					onclick={async () => toggleClass(opt.value)}
				>
					{ASSET_CLASS_LABELS[opt.value]} ({opt.count})
				</button>
			{/each}
		</div>

		{#if !isEmpty}
			<div class="filter-bar__meta">
				<span class="filter-bar__count muted num">
					Mostrando {filteredCount} de {totalCount}
					{totalCount === 1 ? 'ativo' : 'ativos'}
				</span>
				<button type="button" class="btn btn--text btn--sm" onclick={clearFilter}>
					Limpar filtros
				</button>
			</div>
		{/if}
	</div>

	{#if showRfSubRow}
		<div class="filter-bar__subrow">
			{#if facets.rfTypes.length > 0}
				<div class="filter-bar__group">
					<span class="filter-bar__label">Tipo de RF:</span>
					<div class="pill-group">
						{#each facets.rfTypes as opt (opt.value)}
							<button
								type="button"
								class="pill pill--sm"
								class:pill--active={value.rfTypes.includes(opt.value)}
								onclick={async () => toggleRfType(opt.value)}
							>
								{RF_TYPE_LABELS[opt.value]} ({opt.count})
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if facets.indexers.length > 0}
				<div class="filter-bar__group">
					<span class="filter-bar__label">Indexador:</span>
					<div class="pill-group">
						{#each facets.indexers as opt (opt.value)}
							<button
								type="button"
								class="pill pill--sm"
								class:pill--active={value.indexers.includes(opt.value)}
								onclick={async () => toggleIndexer(opt.value)}
							>
								{INDEXER_LABELS[opt.value]} ({opt.count})
							</button>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.filter-bar {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		flex: 1 1 auto;
		min-width: 0;
	}

	.filter-bar__row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.6rem 1rem;
	}

	.filter-bar__meta {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.filter-bar__count {
		font-size: 0.82rem;
	}

	.filter-bar__subrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.65rem 1.25rem;
		padding-top: 0.55rem;
		border-top: 1px dashed $border;
	}

	.filter-bar__group {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.45rem;
	}

	.filter-bar__label {
		font-size: 0.78rem;
		font-weight: 600;
		color: $text-muted;
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}
</style>
