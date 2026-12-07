<script lang="ts">
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import AssetFilterBar from '#lib/components/portfolio/AssetFilterBar.svelte';
	import FixedIncomeAssetForm from '#lib/components/portfolio/FixedIncomeAssetForm.svelte';
	import NonRfAssetForm from '#lib/components/portfolio/NonRfAssetForm.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import CollapsibleCard from '#lib/components/ui/CollapsibleCard.svelte';
	import CollapsibleToggle from '#lib/components/ui/CollapsibleToggle.svelte';
	import ColumnPicker from '#lib/components/ui/ColumnPicker.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import SortableTh from '#lib/components/ui/SortableTh.svelte';
	import type { AssetClass } from '#lib/finance/interfaces';
	import {
		ASSET_CLASS_LABELS,
		ASSET_CLASS_OPTIONS,
		formatIndexerRate,
		RF_TYPE_SHORT_LABELS
	} from '#lib/finance/labels';
	import {
		type AssetFilter,
		deriveAssetFilterFacets,
		EMPTY_ASSET_FILTER,
		matchesAssetFilter
	} from '#lib/utils/asset-filter';
	import { isoToBrDate } from '#lib/utils/date';
	import { createDisclosure } from '#lib/utils/disclosure.svelte';
	import { createTableSort } from '#lib/utils/table-sort.svelte';
	import { type AssetTableColumn, saveUiState } from '#lib/utils/ui-state';
	import type { ActionData, PageData } from './$types';

	type AssetListRow = PageData['assets'][number];

	const TOGGLEABLE_COLUMNS: ReadonlyArray<{ key: AssetTableColumn; label: string }> = [
		{ key: 'type', label: 'Classe / Taxa' },
		{ key: 'holdingDays', label: 'Idade' },
		{ key: 'maturityDate', label: 'Vencimento' },
		{ key: 'remainingCostBasis', label: 'Custo Restante' },
		{ key: 'currentValue', label: 'Valor Atual (Curva / Cota)' },
		{ key: 'marketValue', label: 'Mercado' },
		{ key: 'totalReturn', label: 'Lucro (R$)' },
		{ key: 'totalReturnPercent', label: 'Lucro (%)' },
		{ key: 'xirr', label: 'TIR (a.a.)' },
		{ key: 'portfolioShare', label: '% Carteira' },
		{ key: 'brokerName', label: 'Corretora' }
	];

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

	const CREATE_CLASS_OPTIONS: ReadonlyArray<{ value: AssetClass; label: string }> =
		ASSET_CLASS_OPTIONS.map((cls) => ({ value: cls, label: ASSET_CLASS_LABELS[cls] }));

	let selectedCreateClass = $state<AssetClass>('RENDA_FIXA');
	let filter = $state<AssetFilter>(EMPTY_ASSET_FILTER);
	let hiddenColumns = $derived(data.hiddenColumns);

	const createDrawer = createDisclosure({
		lockedOpen: () => data.assets.length === 0,
		autoOpen: () => form?.createError
	});

	/**
	 * Update the active asset filter state.
	 */
	function handleFilterChange(nextFilter: AssetFilter): void {
		filter = nextFilter;
	}

	/**
	 * Immutably update the search query inside `filter` on input changes.
	 */
	function handleSearchInput(event: Event): void {
		filter = { ...filter, query: (event.currentTarget as HTMLInputElement).value };
	}

	/**
	 * Update local hidden columns immediately and persist the selection to SQLite.
	 */
	async function handleHiddenColumnsChange(nextHidden: AssetTableColumn[]): Promise<void> {
		hiddenColumns = nextHidden;
		await saveUiState('assets.hiddenColumns', nextHidden);
	}

	const facets = $derived(deriveAssetFilterFacets(data.assets));
	const filteredAssets = $derived(data.assets.filter((item) => matchesAssetFilter(item, filter)));

	const assetsSort = createTableSort(
		() => filteredAssets,
		{
			name: { kind: 'text', value: (r) => r.name },
			type: { kind: 'text', value: formatAssetTypeSortValue },
			holdingDays: {
				kind: 'decimal',
				value: (r) => (r.holdingDays === null ? null : String(r.holdingDays))
			},
			maturityDate: { kind: 'date', value: (r) => r.maturityDate },
			remainingCostBasis: { kind: 'decimal', value: (r) => r.remainingCostBasis },
			currentValue: { kind: 'decimal', value: (r) => r.curve?.grossValue },
			marketValue: { kind: 'decimal', value: (r) => r.market?.grossValue },
			totalReturn: { kind: 'decimal', value: (r) => r.curve?.totalReturnGross },
			totalReturnPercent: { kind: 'decimal', value: (r) => r.curve?.totalReturnPercentGross },
			xirr: { kind: 'decimal', value: (r) => r.curve?.xirrNet },
			portfolioShare: { kind: 'decimal', value: (r) => r.portfolioShare },
			brokerName: { kind: 'text', value: (r) => r.brokerName }
		},
		() => data.sort,
		async (nextSort) => saveUiState('assets.sort', nextSort)
	);
</script>

<section class="page-head">
	<div>
		<h1>Ativos</h1>
		<p class="muted">
			Cadastre títulos de Renda Fixa, FIIs, ETFs, Fundos e Ações e acompanhe cada posição.
		</p>
	</div>
	<CollapsibleToggle
		size="lg"
		disclosure={createDrawer}
		closedLabel="+ Novo ativo"
		openLabel="Fechar formulário"
	/>
</section>

{#if form?.deleteError}
	<Callout variant="error">{form.deleteError}</Callout>
{/if}
{#if form?.deleteSuccess}
	<Callout variant="success">{form.deleteSuccess}</Callout>
{/if}

<div class="stack">
	<CollapsibleCard disclosure={createDrawer} title="Novo ativo">
		{#snippet subtitle()}
			Escolha a classe e informe os dados principais. Em seguida, você será levado à página do ativo
			para registrar compras, proventos, desdobramentos ou cotações.
		{/snippet}

		<div class="class-selector">
			<SegmentedControl
				options={CREATE_CLASS_OPTIONS}
				value={selectedCreateClass}
				onChange={(next: AssetClass) => {
					selectedCreateClass = next;
				}}
			/>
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
	</CollapsibleCard>

	{#if data.assets.length > 0}
		<section class="card">
			<div class="list-toolbar">
				<AssetFilterBar
					{facets}
					value={filter}
					totalCount={data.assets.length}
					filteredCount={filteredAssets.length}
					onChange={handleFilterChange}
				/>

				<div class="toolbar-controls">
					<input
						class="input search-input"
						type="search"
						placeholder="Buscar ativo ou ticker..."
						value={filter.query}
						oninput={handleSearchInput}
					/>
					<ColumnPicker
						columns={TOGGLEABLE_COLUMNS}
						hidden={hiddenColumns}
						onChange={handleHiddenColumnsChange}
					/>
				</div>
			</div>

			{#if assetsSort.rows.length === 0}
				<p class="empty-filter muted">Nenhum ativo corresponde aos filtros selecionados.</p>
			{:else}
				<div class="table-wrap">
					<table class="table">
						<thead>
							<tr>
								<SortableTh sort={assetsSort} column="name">Ativo</SortableTh>
								{#if !hiddenColumns.includes('type')}
									<SortableTh sort={assetsSort} column="type">Classe / Taxa</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('holdingDays')}
									<SortableTh sort={assetsSort} column="holdingDays">Idade</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('maturityDate')}
									<SortableTh sort={assetsSort} column="maturityDate">Vencimento</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('remainingCostBasis')}
									<SortableTh sort={assetsSort} column="remainingCostBasis" align="right">
										Custo Restante
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('currentValue')}
									<SortableTh sort={assetsSort} column="currentValue" align="right">
										Valor Atual (Curva / Cota)
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('marketValue')}
									<SortableTh sort={assetsSort} column="marketValue" align="right">
										Mercado
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('totalReturn')}
									<SortableTh sort={assetsSort} column="totalReturn" align="right">
										Lucro&nbsp;(R$)
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('totalReturnPercent')}
									<SortableTh sort={assetsSort} column="totalReturnPercent" align="right">
										Lucro&nbsp;(%)
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('xirr')}
									<SortableTh sort={assetsSort} column="xirr" align="right">
										TIR&nbsp;(a.a.)
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('portfolioShare')}
									<SortableTh sort={assetsSort} column="portfolioShare" align="right">
										% Carteira
									</SortableTh>
								{/if}
								{#if !hiddenColumns.includes('brokerName')}
									<SortableTh sort={assetsSort} column="brokerName">Corretora</SortableTh>
								{/if}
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
									{#if !hiddenColumns.includes('type')}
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
									{/if}
									{#if !hiddenColumns.includes('holdingDays')}
										<td class="num">
											{#if item.holdingDays !== null}
												<div>{item.holdingDays}d</div>
												{#if item.buyDate}
													<div class="sub muted">{isoToBrDate(item.buyDate)}</div>
												{/if}
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									{#if !hiddenColumns.includes('maturityDate')}
										<td class="num muted">
											{item.maturityDate ? isoToBrDate(item.maturityDate) : '—'}
										</td>
									{/if}
									{#if !hiddenColumns.includes('remainingCostBasis')}
										<td class="num num-right"><Money value={item.remainingCostBasis} /></td>
									{/if}
									{#if !hiddenColumns.includes('currentValue')}
										<td class="num num-right">
											<div class:estimated-value={item.isEstimated}>
												<Money
													value={item.curve?.grossValue}
													prefix={item.isEstimated ? '~' : ''}
												/>
											</div>
											<div class="sub muted">
												Líq.: <Money value={item.curve?.netValue} />
												{#if item.priceSource === 'COST_BASIS'}
													· Custo
												{/if}
											</div>
										</td>
									{/if}
									{#if !hiddenColumns.includes('marketValue')}
										<td class="num num-right">
											{#if item.market?.grossValue}
												<div><Money value={item.market.grossValue} /></div>
												<div class="sub muted">Líq.: <Money value={item.market.netValue} /></div>
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									{#if !hiddenColumns.includes('totalReturn')}
										<td class="num num-right">
											<div><Money value={item.curve?.totalReturnGross} signed /></div>
											<div class="sub muted">
												Líq.: <Money value={item.curve?.totalReturnNet} signed />
											</div>
										</td>
									{/if}
									{#if !hiddenColumns.includes('totalReturnPercent')}
										<td class="num num-right">
											{#if item.curve?.totalReturnPercentGross}
												<div><Percent value={item.curve.totalReturnPercentGross} signed /></div>
												<div class="sub muted">
													Líq.: <Percent value={item.curve.totalReturnPercentNet} signed />
												</div>
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									{#if !hiddenColumns.includes('xirr')}
										<td class="num num-right">
											{#if item.curve?.xirrGross}
												<div><Percent value={item.curve.xirrGross} signed /></div>
												<div class="sub muted">
													Líq.: <Percent value={item.curve.xirrNet} signed />
												</div>
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									{#if !hiddenColumns.includes('portfolioShare')}
										<td class="num num-right">
											{#if item.portfolioShare}
												<Percent value={item.portfolioShare} decimals={1} />
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									{#if !hiddenColumns.includes('brokerName')}
										<td class="muted">{item.brokerName ?? '—'}</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<p class="table-legend">
					<span class="estimated-value num">~</span> Valores em âmbar usam estimativa de taxas do
					BCB —
					<a href="/settings" class="inline-link">Configurações</a>.
				</p>
			{/if}
		</section>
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
	}

	.class-selector {
		margin-bottom: 1rem;
		max-width: 100%;
		overflow-x: auto;
	}

	.list-toolbar {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.65rem;
	}

	.toolbar-controls {
		display: flex;
		align-items: center;
		justify-content: end;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.search-input {
		width: min(260px, 100%);
	}

	@media (max-width: 640px) {
		.toolbar-controls {
			width: 100%;
		}

		.search-input {
			flex: 1 1 180px;
			width: auto;
		}
	}

	.empty-filter {
		margin: 1rem 0 0.25rem;
		font-size: 0.92rem;
	}

	.asset-link {
		color: $accent;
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
		margin: 0.65rem 0 0;
		font-size: 0.82rem;
		color: $text-muted;
	}

	.estimated-value {
		color: $warning;
		font-weight: 600;
	}
</style>
