<script lang="ts">
	import { enhance } from '$app/forms';
	import type { IndexSyncResult, IndexSyncStatus } from '#lib/server/bcb/sync';
	import type { AssetQuoteSyncResult, EnabledAssetQuoteStatus } from '#lib/server/quotes/assets';
	import type {
		MarketBenchmarkSyncResult,
		MarketBenchmarkSyncStatus
	} from '#lib/server/quotes/benchmarks';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let syncStatus = $derived(data.syncStatus);
	let syncing = $state(false);
	let syncResults = $state<IndexSyncResult[] | null>(null);
	let syncError = $state<string | null>(null);

	let marketBenchmarkSyncStatus = $derived(data.marketBenchmarkSyncStatus);
	let marketSyncing = $state(false);
	let marketBenchmarkSyncResults = $state<MarketBenchmarkSyncResult[] | null>(null);
	let onlineAssetSyncResults = $state<AssetQuoteSyncResult[] | null>(null);
	let onlineAssetSyncStatusOverride = $state<EnabledAssetQuoteStatus[] | null>(null);
	const onlineAssetSyncStatus = $derived(
		onlineAssetSyncStatusOverride ?? data.onlineAssetSyncStatus
	);
	let marketSyncError = $state<string | null>(null);

	async function triggerMarketSync() {
		marketSyncing = true;
		marketSyncError = null;
		marketBenchmarkSyncResults = null;
		onlineAssetSyncResults = null;

		try {
			const response = await fetch('/api/sync/market', { method: 'POST' });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const payload = (await response.json()) as {
				ok: boolean;
				results: MarketBenchmarkSyncResult[];
				status: MarketBenchmarkSyncStatus[];
				assetResults: AssetQuoteSyncResult[];
				assetStatus: EnabledAssetQuoteStatus[];
			};
			marketBenchmarkSyncStatus = payload.status;
			marketBenchmarkSyncResults = payload.results;
			onlineAssetSyncResults = payload.assetResults;
			onlineAssetSyncStatusOverride = payload.assetStatus;
			if (!payload.ok) {
				marketSyncError =
					'Alguns dados falharam ao sincronizar (sem internet ou instabilidade no Yahoo Finance). Os dados em cache continuam disponíveis.';
			}
		} catch (err) {
			marketSyncError =
				err instanceof Error
					? `Não foi possível contactar o servidor: ${err.message}`
					: 'Erro ao sincronizar dados de mercado.';
		} finally {
			marketSyncing = false;
		}
	}

	async function triggerBcbSync() {
		syncing = true;
		syncError = null;
		syncResults = null;

		try {
			const response = await fetch('/api/sync/bcb', { method: 'POST' });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const payload = (await response.json()) as {
				ok: boolean;
				results: IndexSyncResult[];
				status: IndexSyncStatus[];
			};
			syncStatus = payload.status;
			syncResults = payload.results;
			if (!payload.ok) {
				syncError =
					'Alguns índices falharam ao sincronizar (sem internet ou instabilidade no BCB). Os dados em cache continuam disponíveis.';
			}
		} catch (err) {
			syncError =
				err instanceof Error
					? `Não foi possível contactar o servidor: ${err.message}`
					: 'Erro ao sincronizar índices.';
		} finally {
			syncing = false;
		}
	}
</script>

<section class="page-header">
	<h1>Configurações</h1>
	<p class="muted">Gerencie corretoras, sincronização de índices BCB e premissas de projeção.</p>
</section>

<div class="stack">
	<!-- BCB Sync -->
	<section class="card">
		<div class="section-head">
			<div>
				<h2>Índices BCB (SGS)</h2>
				<p class="muted">Cache local de CDI, SELIC e IPCA usado na Marcação na Curva.</p>
			</div>
			<button class="btn btn--filled" type="button" onclick={triggerBcbSync} disabled={syncing}>
				{syncing ? 'Sincronizando...' : 'Sincronizar Índices BCB'}
			</button>
		</div>

		{#if syncError}
			<p class="alert alert--warning">{syncError}</p>
		{/if}

		{#if syncResults}
			<ul class="sync-log">
				{#each syncResults as res (res.indexName)}
					<li>
						<strong>{res.indexName}:</strong>
						{#if res.ok}
							<span class="positive">
								{res.insertedOrUpdated} registros sincronizados ({isoToBrDate(res.fromDate)} → {isoToBrDate(
									res.toDate
								)})
							</span>
						{:else}
							<span class="negative">Falha ({res.error})</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Índice</th>
						<th>Periodicidade</th>
						<th>Registros</th>
						<th>Período em cache</th>
						<th>Última sincronização</th>
					</tr>
				</thead>
				<tbody>
					{#each syncStatus as item (item.indexName)}
						<tr>
							<td><strong>{item.indexName}</strong></td>
							<td>{item.periodType === 'DAILY' ? 'Diário' : 'Mensal'}</td>
							<td class="num">{item.count}</td>
							<td class="num">
								{#if item.earliestDate && item.latestDate}
									{isoToBrDate(item.earliestDate)} → {isoToBrDate(item.latestDate)}
								{:else}
									<span class="muted">Sem dados</span>
								{/if}
							</td>
							<td class="num">
								{#if item.lastFetchedAt}
									{item.lastFetchedAt.slice(0, 16).replace('T', ' ')} UTC
								{:else}
									<span class="muted">Nunca</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<!-- Yahoo Finance Market Benchmarks -->
	<section class="card">
		<div class="section-head">
			<div>
				<h2>Dados de mercado (Yahoo Finance)</h2>
				<p class="muted">
					Sincronize benchmarks do Dashboard e ativos com sincronização Yahoo ativada. A atualização
					é manual; não há sincronização agendada.
				</p>
			</div>
			<button
				class="btn btn--filled"
				type="button"
				onclick={triggerMarketSync}
				disabled={marketSyncing}
			>
				{marketSyncing ? 'Sincronizando...' : 'Sincronizar dados de mercado'}
			</button>
		</div>

		{#if marketSyncError}
			<p class="alert alert--warning">{marketSyncError}</p>
		{/if}

		{#if marketBenchmarkSyncResults}
			<ul class="sync-log">
				{#each marketBenchmarkSyncResults as res (res.benchmarkId)}
					<li>
						<strong>{res.label} ({res.symbol}):</strong>
						{#if res.ok}
							<span class="positive">
								{res.insertedOrUpdated} pregões sincronizados ({isoToBrDate(res.fromDate)} → {isoToBrDate(
									res.toDate
								)})
							</span>
						{:else}
							<span class="negative">Falha ({res.error})</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Benchmark</th>
						<th>Símbolo</th>
						<th>Registros</th>
						<th>Período em cache</th>
						<th>Última sincronização</th>
					</tr>
				</thead>
				<tbody>
					{#each marketBenchmarkSyncStatus as item (item.benchmarkId)}
						<tr>
							<td><strong>{item.label}</strong></td>
							<td class="num muted">{item.symbol}</td>
							<td class="num">{item.count}</td>
							<td class="num">
								{#if item.earliestDate && item.latestDate}
									{isoToBrDate(item.earliestDate)} → {isoToBrDate(item.latestDate)}
								{:else}
									<span class="muted">Sem dados</span>
								{/if}
							</td>
							<td class="num">
								{#if item.lastFetchedAt}
									{item.lastFetchedAt.slice(0, 16).replace('T', ' ')} UTC
								{:else}
									<span class="muted">Nunca</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<h3>Resultados dos ativos</h3>
		{#if onlineAssetSyncResults}
			{#if onlineAssetSyncResults.length === 0}
				<p class="muted">Nenhum ativo optou pela cotação online.</p>
			{:else}
				<ul class="sync-log">
					{#each onlineAssetSyncResults as res (res.assetId)}
						<li>
							<strong>{res.symbol ?? `Ativo ${res.assetId}`}:</strong>
							{#if res.ok}
								<span class="positive">{res.insertedOrUpdated} pregões sincronizados</span>
							{:else}
								<span class="negative">Falha ({res.error})</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		<h3>Ativos habilitados</h3>
		{#if onlineAssetSyncStatus.length === 0}
			<p class="muted">Nenhum ativo com cotação online ativada.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Ativo</th><th>Símbolo</th><th>Cotações</th><th>Última cotação</th><th>
								Última sincronização
							</th>
						</tr>
					</thead>
					<tbody>
						{#each onlineAssetSyncStatus as item (item.assetId)}
							<tr>
								<td><a href="/assets/{item.assetId}" class="asset-link">{item.name}</a></td>
								<td class="num muted">{item.symbol ?? '—'}</td>
								<td class="num">{item.count}</td>
								<td class="num">{item.latestDate ? isoToBrDate(item.latestDate) : 'Sem dados'}</td>
								<td class="num">
									{item.lastSyncedAt
										? `${item.lastSyncedAt.slice(0, 16).replace('T', ' ')} UTC`
										: 'Nunca'}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	<!-- Projection Assumptions -->
	<section class="card">
		<h2>Premissas Globais (% a.a.)</h2>
		<p class="muted">
			Taxas anuais usadas para projetar títulos até o vencimento e como fallback quando o cache do
			BCB estiver defasado.
		</p>

		{#if form?.assumptionError}
			<p class="alert alert--error">{form.assumptionError}</p>
		{/if}
		{#if form?.assumptionSuccess}
			<p class="alert alert--success">{form.assumptionSuccess}</p>
		{/if}

		<form method="POST" action="?/saveAssumptions" use:enhance class="assumptions-form">
			<div class="assumptions-grid">
				{#each data.assumptions as item (item.indexName)}
					<label class="field">
						<span>{item.indexName} (% a.a.)</span>
						<input
							class="input num"
							name={item.indexName}
							type="text"
							inputmode="decimal"
							value={item.percentDisplay}
							required
						/>
						{#if !item.isSaved}
							<small class="muted">Valor padrão (ainda não salvo)</small>
						{/if}
					</label>
				{/each}
			</div>

			<div class="actions">
				<button class="btn btn--filled" type="submit">Salvar premissas</button>
			</div>
		</form>
	</section>

	<!-- Brokers -->
	<section class="card">
		<h2>Corretoras</h2>
		<p class="muted">Cadastro opcional para registrar onde cada aplicação está custodiada.</p>

		{#if form?.brokerError}
			<p class="alert alert--error">{form.brokerError}</p>
		{/if}
		{#if form?.brokerSuccess}
			<p class="alert alert--success">{form.brokerSuccess}</p>
		{/if}

		<form method="POST" action="?/addBroker" use:enhance class="inline-form">
			<label class="field">
				<span>Nome</span>
				<input class="input" name="name" type="text" placeholder="Ex: BTG Pactual" required />
			</label>
			<label class="field">
				<span>Observações (opcional)</span>
				<input class="input" name="notes" type="text" placeholder="Ex: Conta principal" />
			</label>
			<button class="btn btn--filled" type="submit">Adicionar</button>
		</form>

		{#if data.brokers.length === 0}
			<p class="muted empty">Nenhuma corretora cadastrada ainda.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Nome</th>
							<th>Observações</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.brokers as broker (broker.id)}
							<tr>
								<td><strong>{broker.name}</strong></td>
								<td class="muted">{broker.notes ?? '—'}</td>
								<td>
									<form method="POST" action="?/deleteBroker" use:enhance>
										<input type="hidden" name="id" value={broker.id} />
										<button class="btn btn--text btn--danger btn--sm" type="submit">Remover</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
</div>

<style>
	.page-header {
		margin-bottom: 1.25rem;
	}

	.page-header h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-header p {
		margin: 0;
	}

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	section > p.muted {
		margin: 0 0 1rem;
		font-size: 0.92rem;
	}

	.section-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.section-head p {
		margin: 0;
		font-size: 0.92rem;
	}

	.sync-log {
		margin: 0 0 1rem;
		padding: 0.75rem 1rem 0.75rem 2rem;
		background: var(--surface-muted);
		border-radius: 6px;
		font-size: 0.88rem;
	}

	.assumptions-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.inline-form {
		display: grid;
		grid-template-columns: minmax(180px, 1fr) minmax(200px, 1.4fr) auto;
		gap: 0.75rem;
		align-items: end;
		margin-bottom: 1rem;
	}

	.actions {
		display: flex;
		justify-content: flex-start;
	}

	.empty {
		margin: 0.5rem 0 0;
		font-size: 0.92rem;
	}

	@media (max-width: 640px) {
		.inline-form {
			grid-template-columns: 1fr;
		}
	}
</style>
