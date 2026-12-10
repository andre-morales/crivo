<script lang="ts">
	import { goto } from '$app/navigation';
	import AssetFilterBar from '#lib/components/portfolio/AssetFilterBar.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
	import { type AssetFilter, serializeAssetFilterParams } from '#lib/utils/asset-filter';
	import { saveUiState } from '#lib/utils/ui-state';
	import type { PageData } from './$types';
	import ComparisonChartCard from './ComparisonChartCard.svelte';
	import AddBenchmarkDialog from './ManageBenchmarkDialog.svelte';

	const { data }: { data: PageData } = $props();

	let benchmarksDialogOpen = $state(false);

	function openBenchmarksDialog(): void {
		benchmarksDialogOpen = true;
	}

	function closeBenchmarksDialog(): void {
		benchmarksDialogOpen = false;
	}

	/**
	 * Navigate with updated URL search params when the user changes active asset filters.
	 */
	async function handleFilterChange(nextFilter: AssetFilter): Promise<void> {
		const query = serializeAssetFilterParams(nextFilter).toString();
		await goto(query ? `/investments/compare?${query}` : '/investments/compare', { reset: false });
	}

	async function handleEnabledBenchmarksChange(ids: AvailableBenchmarkId[]): Promise<void> {
		await saveUiState('compare.benchmarks', ids);
	}
</script>

<section class="page-head">
	<div>
		<h1>Comparador</h1>
		<p class="muted">
			Avalie a carteira inteira ou qualquer recorte de ativos contra CDI, IPCA, Selic e benchmarks
			online em patrimônio real ou retorno ponderado (TWR).
		</p>
	</div>

	<button class="btn btn--filled btn--lg" type="button" onclick={openBenchmarksDialog}>
		Configurar benchmarks
	</button>
</section>

{#if data.evaluationErrors.length > 0}
	<Callout variant="warning">
		<strong>Alguns ativos não puderam ser avaliados:</strong>
		<ul class="error-list">
			{#each data.evaluationErrors as item (item.assetId)}
				<li>
					<a href="/investments/assets/{item.assetId}" class="inline-link">{item.assetName}</a>: {item.error}
				</li>
			{/each}
		</ul>
	</Callout>
{/if}

<div class="stack">
	{#if data.totalAssetCount === 0}
		<section class="card empty-state">
			<h2>Nenhum ativo cadastrado ainda</h2>
			<p class="muted">
				Cadastre seus investimentos e lançamentos para comparar o desempenho com benchmarks de
				mercado.
			</p>
			<a class="btn btn--filled btn--lg" href="/investments/assets">Ir para Ativos</a>
		</section>
	{:else}
		<section class="card">
			<AssetFilterBar
				facets={data.facets}
				value={data.filter}
				totalCount={data.totalAssetCount}
				filteredCount={data.matchedAssetCount}
				onChange={handleFilterChange}
			/>
		</section>

		{#if data.matchedAssetCount === 0}
			<section class="card empty-state">
				<h2>Nenhum ativo corresponde aos filtros selecionados</h2>
				<p class="muted">
					Ajuste as classes, tipos ou indexadores acima para incluir ativos na comparação.
				</p>
			</section>
		{:else}
			<ComparisonChartCard
				comparison={data.comparison}
				asOfDate={data.asOfDate}
				initialEnabledBenchmarks={data.enabledBenchmarks}
				onEnabledBenchmarksChange={handleEnabledBenchmarksChange}
			/>
		{/if}
	{/if}
</div>

<AddBenchmarkDialog
	open={benchmarksDialogOpen}
	onClose={closeBenchmarksDialog}
	marketBenchmarks={data.marketBenchmarks}
/>

<style lang="scss">
	.page-head {
		h1 {
			margin: 0 0 0.25rem;
			font-size: 1.45rem;
		}

		p {
			margin: 0;
			max-width: 72ch;
		}
	}

	.empty-state {
		text-align: center;
		padding: 2rem 1.25rem;

		h2 {
			margin: 0 0 0.35rem;
			font-size: 1.15rem;
		}

		p {
			margin: 0 0 1rem;
		}
	}

	.error-list {
		margin: 0.35rem 0 0;
		padding-left: 1.2rem;
	}
</style>
