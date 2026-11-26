<script lang="ts">
	import FixedIncomeAssetForm from '#lib/components/FixedIncomeAssetForm.svelte';
	import { RF_TYPE_SHORT_LABELS } from '#lib/finance/labels';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let showCreateForm = $state(false);
	const isFormVisible = $derived(
		showCreateForm || data.assets.length === 0 || Boolean(form?.createError)
	);
</script>

<section class="page-head">
	<div>
		<h1>Ativos — Renda Fixa</h1>
		<p class="muted">
			Cadastre títulos de Renda Fixa e acompanhe Marcação na Curva vs. Mercado por ativo.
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
			<h2>Novo título de Renda Fixa</h2>
			<p class="muted">
				Após salvar, você será levado à página do ativo para registrar compras, cupons, amortizações
				e marcações a mercado.
			</p>

			<FixedIncomeAssetForm
				action="?/createAsset"
				submitLabel="Criar ativo"
				brokers={data.brokers}
				error={form?.createError ?? null}
			/>
		</section>
	{/if}

	{#if data.assets.length > 0}
		<section class="card">
			<p class="table-legend">
				<span class="estimated-value num">~</span> Valores em âmbar, se presentes, usam estimativa
				para dias sem taxa oficial do BCB —
				<a href="/settings" class="inline-link">sincronizar em Configurações</a>.
			</p>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Ativo</th>
							<th>Tipo / Taxa</th>
							<th>Vencimento</th>
							<th class="num-right">Principal Restante</th>
							<th class="num-right">Curva</th>
							<th class="num-right">Mercado</th>
							<th class="num-right">Lucro na Curva</th>
							<th>Corretora</th>
						</tr>
					</thead>
					<tbody>
						{#each data.assets as item (item.id)}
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
										{#if item.rfType}
											<span class="badge">{RF_TYPE_SHORT_LABELS[item.rfType]}</span>
										{/if}
										<span class="badge badge--accent">{item.rateFormatted}</span>
									</div>
								</td>
								<td class="num muted">
									{item.maturityDate ? isoToBrDate(item.maturityDate) : '—'}
								</td>
								<td class="num num-right">{item.remainingCostBasisFormatted}</td>
								<td class="num num-right">
									<div class:estimated-value={item.isEstimated}>
										{#if item.isEstimated}~{/if}{item.curveValueFormatted}
									</div>
									<div class="sub muted">Líq.: {item.netCurveValueFormatted}</div>
								</td>
								<td class="num num-right">
									{#if item.marketValueFormatted}
										<div>{item.marketValueFormatted}</div>
										<div class="sub muted">Líq.: {item.netMarketValueFormatted}</div>
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">
									<span
										class:positive={item.totalReturnCurveSign > 0}
										class:negative={item.totalReturnCurveSign < 0}
									>
										{item.totalReturnCurveFormatted}
									</span>
									{#if item.totalReturnPercentCurveFormatted}
										<div
											class="sub"
											class:positive={item.totalReturnCurveSign > 0}
											class:negative={item.totalReturnCurveSign < 0}
										>
											{item.totalReturnPercentCurveFormatted} bruto
										</div>
									{/if}
									<div class="sub muted">
										Líq.: {item.netTotalReturnCurveFormatted}
									</div>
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
		margin: 0 0 1rem;
		font-size: 0.92rem;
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
		margin: 0 0 0.75rem;
		font-size: 0.84rem;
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
