<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import AssetFilterBar from '#lib/components/portfolio/AssetFilterBar.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import CollapsibleCard from '#lib/components/ui/CollapsibleCard.svelte';
	import CollapsibleToggle from '#lib/components/ui/CollapsibleToggle.svelte';
	import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
	import { type AssetFilter, serializeAssetFilterParams } from '#lib/utils/asset-filter';
	import { createDisclosure } from '#lib/utils/disclosure.svelte';
	import { saveUiState } from '#lib/utils/ui-state';
	import type { ActionData, PageData } from './$types';
	import ComparisonChartCard from './ComparisonChartCard.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let addingBenchmark = $state(false);
	const benchmarksDrawer = createDisclosure({
		autoOpen: () => form?.addError ?? form?.deleteError
	});

	/**
	 * Navigate with updated URL search params when the user changes active asset filters.
	 */
	async function handleFilterChange(nextFilter: AssetFilter): Promise<void> {
		const query = serializeAssetFilterParams(nextFilter).toString();
		await goto(query ? `/compare?${query}` : '/compare', { reset: false });
	}

	/**
	 * Persist toggled benchmark series selection to SQLite UI state.
	 */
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

	<CollapsibleToggle
		size="lg"
		disclosure={benchmarksDrawer}
		closedLabel="+ Benchmark"
		openLabel="Fechar benchmarks"
	/>
</section>

{#if form?.addSuccess}
	<Callout variant="success">{form.addSuccess}</Callout>
{/if}
{#if form?.deleteSuccess}
	<Callout variant="success">{form.deleteSuccess}</Callout>
{/if}
{#if form?.deleteError}
	<Callout variant="error">{form.deleteError}</Callout>
{/if}

{#if data.evaluationErrors.length > 0}
	<Callout variant="warning">
		<strong>Alguns ativos não puderam ser avaliados:</strong>
		<ul class="error-list">
			{#each data.evaluationErrors as item (item.assetId)}
				<li>
					<a href="/assets/{item.assetId}" class="inline-link">{item.assetName}</a>: {item.error}
				</li>
			{/each}
		</ul>
	</Callout>
{/if}

<div class="stack">
	<CollapsibleCard disclosure={benchmarksDrawer} title="Benchmarks de mercado">
		{#snippet subtitle()}
			Adicione tickers de índices ou ETFs. As cotações são baixadas automaticamente ao cadastrar e
			podem ser atualizadas em lote em
			<a href="/settings" class="inline-link">Configurações</a>.
		{/snippet}

		{#if form?.addError}
			<Callout variant="error">{form.addError}</Callout>
		{/if}

		<form
			method="POST"
			action="?/addBenchmark"
			class="benchmark-form"
			use:enhance={() => {
				addingBenchmark = true;
				return async ({ update }) => {
					await update();
					addingBenchmark = false;
				};
			}}
		>
			<label class="field">
				<span>Ticker</span>
				<input
					class="input num input--lg"
					name="symbol"
					type="text"
					placeholder="Ex: IMAB11.SA, B5P211.SA, ^GSPC"
					required
				/>
			</label>

			<button class="btn btn--filled btn--lg" type="submit" disabled={addingBenchmark}>
				{addingBenchmark ? 'Sincronizando...' : 'Adicionar e sincronizar'}
			</button>
		</form>

		{#if data.marketBenchmarks.length === 0}
			<p class="muted empty-benchmarks">Nenhum benchmark de mercado cadastrado.</p>
		{:else}
			<div class="benchmark-list">
				{#each data.marketBenchmarks as symbol (symbol)}
					<div class="benchmark-chip">
						<span class="num"><strong>{symbol}</strong></span>
						<form method="POST" action="?/deleteBenchmark" use:enhance>
							<input type="hidden" name="symbol" value={symbol} />
							<button class="btn btn--text btn--danger btn--sm" type="submit">Remover</button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</CollapsibleCard>

	{#if data.totalAssetCount === 0}
		<section class="card empty-state">
			<h2>Nenhum ativo cadastrado ainda</h2>
			<p class="muted">
				Cadastre seus investimentos e lançamentos para comparar o desempenho com benchmarks de
				mercado.
			</p>
			<a class="btn btn--filled btn--lg" href="/assets">Ir para Ativos</a>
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

<style lang="scss">
	@use 'tokens' as *;

	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
		max-width: 72ch;
	}

	.benchmark-form {
		display: flex;
		align-items: flex-end;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.benchmark-form .field {
		min-width: min(320px, 100%);
	}

	.benchmark-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1rem;
		padding-top: 0.85rem;
		border-top: 1px dashed $border;
	}

	.benchmark-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.2rem 0.4rem 0.2rem 0.7rem;
		border-radius: 999px;
		border: 1px solid $border;
		background: $surface-muted;
		font-size: 0.85rem;
	}

	.empty-benchmarks {
		margin: 0.85rem 0 0;
		font-size: 0.88rem;
	}

	.empty-state {
		text-align: center;
		padding: 2rem 1.25rem;
	}

	.empty-state h2 {
		margin: 0 0 0.35rem;
		font-size: 1.15rem;
	}

	.empty-state p {
		margin: 0 0 1rem;
	}

	.error-list {
		margin: 0.35rem 0 0;
		padding-left: 1.2rem;
	}
</style>
