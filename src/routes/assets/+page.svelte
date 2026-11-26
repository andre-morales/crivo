<script lang="ts">
	import FixedIncomeAssetForm from '#lib/components/FixedIncomeAssetForm.svelte';
	import Money from '#lib/components/Money.svelte';
	import NonRfAssetForm from '#lib/components/NonRfAssetForm.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import SortableTh from '#lib/components/SortableTh.svelte';
	import {
		ASSET_CLASS_LABELS,
		ASSET_CLASS_OPTIONS,
		formatIndexerRate,
		RF_TYPE_SHORT_LABELS
	} from '#lib/finance/labels';
	import type { AssetClass } from '#lib/server/db/schema';
	import { isoToBrDate } from '#lib/utils/date';
	import { createTableSort } from '#lib/utils/table-sort.svelte';
	import type { ActionData, PageData } from './$types';

	type AssetListRow = PageData['assets'][number];

	/**
	 * Format an asset's class/type and rate into a single sortable label.
	 */
	function formatAssetTypeSortValue(item: AssetListRow): string {
		if (item.assetClass === 'RENDA_FIXA') {
			const typeLabel = item.rfType ? RF_TYPE_SHORT_LABELS[item.rfType] : 'RF';
			if (item.indexer && item.rate) {
				return `${typeLabel} ${formatIndexerRate(item.indexer, item.rate)}`;
			}
			return typeLabel;
		}
		return ASSET_CLASS_LABELS[item.assetClass];
	}

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let showCreateForm = $state(false);
	let selectedCreateClass = $state<AssetClass>('RENDA_FIXA');
	let selectedFilterClass = $state<AssetClass | 'ALL'>('ALL');

	const isFormVisible = $derived(
		showCreateForm || data.assets.length === 0 || Boolean(form?.createError)
	);

	const filteredAssets = $derived(
		selectedFilterClass === 'ALL'
			? data.assets
			: data.assets.filter((item) => item.assetClass === selectedFilterClass)
	);

	const assetsSort = createTableSort(
		() => filteredAssets,
		{
			name: { kind: 'text', value: (r) => r.name },
			type: { kind: 'text', value: formatAssetTypeSortValue },
			maturityDate: { kind: 'date', value: (r) => r.maturityDate },
			remainingCostBasis: { kind: 'decimal', value: (r) => r.remainingCostBasis },
			currentValue: { kind: 'decimal', value: (r) => r.currentValue },
			marketValue: { kind: 'decimal', value: (r) => r.marketValue },
			totalReturn: { kind: 'decimal', value: (r) => r.totalReturn },
			totalReturnPercent: { kind: 'decimal', value: (r) => r.totalReturnPercent },
			brokerName: { kind: 'text', value: (r) => r.brokerName }
		},
		{ key: 'name', dir: 'asc' }
	);

	const classCounts = $derived.by(() => {
		const counts: Record<AssetClass, number> = {
			RENDA_FIXA: 0,
			FII: 0,
			ETF: 0,
			FUNDO: 0,
			ACAO: 0
		};
		for (const item of data.assets) {
			counts[item.assetClass] += 1;
		}
		return counts;
	});
</script>

<section class="page-head">
	<div>
		<h1>Ativos</h1>
		<p class="muted">
			Cadastre títulos de Renda Fixa, FIIs, ETFs, Fundos e Ações e acompanhe cada posição.
		</p>
	</div>
	{#if data.assets.length > 0}
		<button
			class="btn btn--filled"
			type="button"
			onclick={() => (showCreateForm = !showCreateForm)}
		>
			{isFormVisible ? 'Fechar formulário' : '+ Novo ativo'}
		</button>
	{/if}
</section>

{#if form?.deleteError}
	<p class="alert alert--error">{form.deleteError}</p>
{/if}
{#if form?.deleteSuccess}
	<p class="alert alert--success">{form.deleteSuccess}</p>
{/if}

<div class="stack">
	{#if isFormVisible}
		<section class="card">
			<h2>Novo ativo</h2>
			<p class="muted">
				Escolha a classe e informe os dados principais. Em seguida, você será levado à página do
				ativo para registrar compras, proventos, desdobramentos ou cotações.
			</p>

			<div class="class-pills" role="group" aria-label="Classe do novo ativo">
				{#each ASSET_CLASS_OPTIONS as cls (cls)}
					<button
						type="button"
						class="pill"
						class:pill--active={selectedCreateClass === cls}
						onclick={() => (selectedCreateClass = cls)}
					>
						{ASSET_CLASS_LABELS[cls]}
					</button>
				{/each}
			</div>

			{#if selectedCreateClass === 'RENDA_FIXA'}
				<FixedIncomeAssetForm
					action="?/createAsset"
					submitLabel="Criar ativo"
					brokers={data.brokers}
					error={form?.createError ?? null}
				/>
			{:else}
				<NonRfAssetForm
					action="?/createAsset"
					submitLabel="Criar ativo"
					assetClass={selectedCreateClass}
					brokers={data.brokers}
					error={form?.createError ?? null}
				/>
			{/if}
		</section>
	{/if}

	{#if data.assets.length > 0}
		<section class="card">
			<div class="list-toolbar">
				<div class="class-pills" role="group" aria-label="Filtrar por classe">
					<button
						type="button"
						class="pill"
						class:pill--active={selectedFilterClass === 'ALL'}
						onclick={() => (selectedFilterClass = 'ALL')}
					>
						Todos ({data.assets.length})
					</button>
					{#each ASSET_CLASS_OPTIONS as cls (cls)}
						{#if classCounts[cls] > 0}
							<button
								type="button"
								class="pill"
								class:pill--active={selectedFilterClass === cls}
								onclick={() => (selectedFilterClass = cls)}
							>
								{ASSET_CLASS_LABELS[cls]} ({classCounts[cls]})
							</button>
						{/if}
					{/each}
				</div>

				<p class="table-legend">
					<span class="estimated-value num">~</span> Valores em âmbar usam estimativa de taxas do
					BCB — <a href="/settings" class="inline-link">Configurações</a>.
				</p>
			</div>

			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<SortableTh sort={assetsSort} column="name">Ativo</SortableTh>
							<SortableTh sort={assetsSort} column="type">Classe / Taxa</SortableTh>
							<SortableTh sort={assetsSort} column="maturityDate">Vencimento</SortableTh>
							<SortableTh sort={assetsSort} column="remainingCostBasis" align="right">
								Custo Restante
							</SortableTh>
							<SortableTh sort={assetsSort} column="currentValue" align="right">
								Valor Atual (Curva / Cota)
							</SortableTh>
							<SortableTh sort={assetsSort} column="marketValue" align="right">Mercado</SortableTh>
							<SortableTh sort={assetsSort} column="totalReturn" align="right">
								Lucro (R$)
							</SortableTh>
							<SortableTh sort={assetsSort} column="totalReturnPercent" align="right">
								Lucro (%)
							</SortableTh>
							<SortableTh sort={assetsSort} column="brokerName">Corretora</SortableTh>
						</tr>
					</thead>
					<tbody>
						{#each assetsSort.rows as item (item.id)}
							<tr>
								<td>
									<a href="/assets/{item.id}" class="asset-link">
										<strong>{item.name}</strong>
									</a>
									{#if item.ticker ?? item.issuer}
										<div class="sub muted">
											{[item.ticker, item.issuer].filter(Boolean).join(' · ')}
										</div>
									{/if}
								</td>
								<td>
									<div class="badges">
										{#if item.assetClass === 'RENDA_FIXA'}
											{#if item.rfType}
												<span class="badge">{RF_TYPE_SHORT_LABELS[item.rfType]}</span>
											{/if}
											{#if item.indexer && item.rate}
												<span class="badge badge--accent">
													{formatIndexerRate(item.indexer, item.rate)}
												</span>
											{/if}
										{:else}
											<span class="badge">{ASSET_CLASS_LABELS[item.assetClass]}</span>
										{/if}
									</div>
								</td>
								<td class="num muted">
									{item.maturityDate ? isoToBrDate(item.maturityDate) : '—'}
								</td>
								<td class="num num-right"><Money value={item.remainingCostBasis} /></td>
								<td class="num num-right">
									<div class:estimated-value={item.isEstimated}>
										<Money value={item.currentValue} prefix={item.isEstimated ? '~' : ''} />
									</div>
									<div class="sub muted">
										Líq.: <Money value={item.netCurrentValue} />
										{#if item.priceSource === 'COST_BASIS'}
											· Custo
										{/if}
									</div>
								</td>
								<td class="num num-right">
									{#if item.marketValue}
										<div><Money value={item.marketValue} /></div>
										<div class="sub muted">Líq.: <Money value={item.netMarketValue} /></div>
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">
									<div><Money value={item.totalReturn} signed /></div>
									<div class="sub muted">Líq.: <Money value={item.netTotalReturn} signed /></div>
								</td>
								<td class="num num-right">
									{#if item.totalReturnPercent}
										<div><Percent value={item.totalReturnPercent} signed /></div>
										<div class="sub muted">
											Líq.: <Percent value={item.netTotalReturnPercent} signed />
										</div>
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="muted">{item.brokerName ?? '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
</div>

<style>
	.page-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	section > p.muted {
		margin: 0 0 0.85rem;
		font-size: 0.92rem;
	}

	.class-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-bottom: 1rem;
	}

	.pill {
		padding: 0.35rem 0.75rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text-muted);
		font: inherit;
		font-size: 0.84rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.12s ease,
			border-color 0.12s ease,
			color 0.12s ease;
	}

	.pill:hover {
		border-color: var(--accent);
		color: var(--text);
	}

	.pill--active {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent);
	}

	.list-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.5rem;
	}

	.list-toolbar .class-pills {
		margin-bottom: 0;
	}

	.asset-link {
		color: var(--accent);
	}

	.asset-link:hover {
		text-decoration: underline;
	}

	.sub {
		font-size: 0.8rem;
		margin-top: 0.15rem;
	}

	.badges {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 0.35rem;
		white-space: nowrap;
	}

	.table-legend {
		margin: 0;
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.estimated-value {
		color: var(--warning);
		font-weight: 600;
	}

	.inline-link {
		color: var(--accent);
		text-decoration: underline;
	}
</style>
