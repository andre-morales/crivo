<script lang="ts">
	import { enhance } from '$app/forms';
	import Callout from '#lib/components/ui/Callout.svelte';
	import type { IndexSyncResult, IndexSyncStatus } from '#lib/server/bcb/sync';
	import type { SymbolSyncResult, SymbolSyncStatus } from '#lib/server/quotes/sync';
	import type { ActionData, PageData } from './$types';
	import SyncStatusCard, { type SyncCardResult, type SyncCardRow } from './SyncStatusCard.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	const bcbRows = $derived(data.syncStatus.map(toBcbRow));
	const marketRows = $derived(data.marketSyncStatus.map(toMarketRow));

	function toBcbRow(item: IndexSyncStatus): SyncCardRow {
		return {
			key: item.indexName,
			label: item.indexName,
			isStrong: true,
			periodLabel: item.periodType === 'DAILY' ? 'Diário' : 'Mensal',
			count: item.count,
			earliestDate: item.earliestDate,
			latestDate: item.latestDate,
			lastFetchedAt: item.lastFetchedAt
		};
	}

	function toBcbResult(res: IndexSyncResult): SyncCardResult {
		return {
			key: res.indexName,
			label: res.indexName,
			ok: res.ok,
			insertedOrUpdated: res.insertedOrUpdated,
			fromDate: res.fromDate,
			toDate: res.toDate,
			error: res.error
		};
	}

	function toMarketRow(item: SymbolSyncStatus): SyncCardRow {
		return {
			key: item.symbol,
			label: item.symbol,
			isStrong: item.isBenchmark,
			isNumericLabel: true,
			badge: item.isBenchmark ? 'Benchmark' : undefined,
			count: item.count,
			earliestDate: item.earliestDate,
			latestDate: item.latestDate,
			lastFetchedAt: item.lastFetchedAt
		};
	}

	function toMarketResult(res: SymbolSyncResult): SyncCardResult {
		return {
			key: res.symbol,
			label: res.symbol,
			ok: res.ok,
			insertedOrUpdated: res.insertedOrUpdated,
			fromDate: res.fromDate,
			toDate: res.toDate,
			error: res.error
		};
	}

	async function postSync<T>(url: string): Promise<T> {
		const response = await fetch(url, { method: 'POST' });
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		return (await response.json()) as T;
	}

	async function syncBcb() {
		const payload = await postSync<{
			ok: boolean;
			results: IndexSyncResult[];
			status: IndexSyncStatus[];
		}>('/api/sync/bcb');
		return {
			ok: payload.ok,
			rows: payload.status.map(toBcbRow),
			results: payload.results.map(toBcbResult)
		};
	}

	async function syncMarket() {
		const payload = await postSync<{
			ok: boolean;
			results: SymbolSyncResult[];
			status: SymbolSyncStatus[];
		}>('/api/sync/market');
		return {
			ok: payload.ok,
			rows: payload.status.map(toMarketRow),
			results: payload.results.map(toMarketResult)
		};
	}
</script>

<section class="page-header">
	<h1>Configurações</h1>
	<p class="muted">Gerencie corretoras, sincronização de índices BCB e premissas de projeção.</p>
</section>

<div class="stack">
	<SyncStatusCard
		title="Índices BCB (SGS)"
		description="Cache local de CDI, SELIC e IPCA usado na Marcação na Curva."
		buttonLabel="Sincronizar Índices BCB"
		itemHeader="Índice"
		unitLabel="registros"
		showPeriodColumn
		initialRows={bcbRows}
		partialFailureMessage="Alguns índices falharam ao sincronizar (sem internet ou instabilidade no BCB). Os dados em cache continuam disponíveis."
		networkErrorFallback="Erro ao sincronizar índices."
		fetchSync={syncBcb}
	/>

	<SyncStatusCard
		title="Dados de mercado (Yahoo Finance)"
		description="Sincronize benchmarks do Dashboard e ativos com cotação online ativada. A atualização é manual; não há sincronização agendada."
		buttonLabel="Sincronizar dados de mercado"
		itemHeader="Símbolo"
		unitLabel="pregões"
		initialRows={marketRows}
		partialFailureMessage="Alguns dados falharam ao sincronizar (sem internet ou instabilidade no Yahoo Finance). Os dados em cache continuam disponíveis."
		networkErrorFallback="Erro ao sincronizar dados de mercado."
		fetchSync={syncMarket}
	/>

	<!-- Projection Assumptions -->
	<section class="card">
		<h2>Premissas Globais (% a.a.)</h2>
		<p class="muted">
			Taxas anuais usadas para projetar títulos até o vencimento e como fallback quando o cache do
			BCB estiver defasado.
		</p>

		{#if form?.assumptionError}
			<Callout variant="error">{form.assumptionError}</Callout>
		{/if}
		{#if form?.assumptionSuccess}
			<Callout variant="success">{form.assumptionSuccess}</Callout>
		{/if}

		<form method="POST" action="?/saveAssumptions" use:enhance class="assumptions-form">
			<div class="assumptions-grid">
				{#each data.assumptions as item (item.indexName)}
					<label class="field">
						<span>{item.indexName} (% a.a.)</span>
						<input
							class="input num input--lg"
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
				<button class="btn btn--filled btn--lg" type="submit">Salvar premissas</button>
			</div>
		</form>
	</section>

	<!-- Brokers -->
	<section class="card">
		<h2>Corretoras</h2>
		<p class="muted">Cadastro opcional para registrar onde cada aplicação está custodiada.</p>

		{#if form?.brokerError}
			<Callout variant="error">{form.brokerError}</Callout>
		{/if}
		{#if form?.brokerSuccess}
			<Callout variant="success">{form.brokerSuccess}</Callout>
		{/if}

		<form method="POST" action="?/addBroker" use:enhance class="inline-form">
			<label class="field">
				<span>Nome</span>
				<input
					class="input input--lg"
					name="name"
					type="text"
					placeholder="Ex: BTG Pactual"
					required
				/>
			</label>
			<label class="field">
				<span>Observações (opcional)</span>
				<input class="input input--lg" name="notes" type="text" placeholder="Ex: Conta principal" />
			</label>
			<button class="btn btn--filled btn--lg" type="submit">Adicionar</button>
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
