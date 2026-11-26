<script lang="ts">
	import { enhance } from '$app/forms';
	import RfTransactionForm from '#lib/components/RfTransactionForm.svelte';
	import { TRANSACTION_TYPE_LABELS } from '#lib/finance/labels';
	import type { SerializedTransactionRow } from '#lib/server/portfolio/fixed-income';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let editingTx = $state<SerializedTransactionRow | null>(null);
</script>

<section class="page-head">
	<h1>Lançamentos</h1>
	<p class="muted">Registro global de compras, cupons, amortizações, vendas e vencimentos.</p>
</section>

<div class="stack">
	<section class="card">
		<h2>Novo Lançamento Rápido</h2>
		{#if data.assets.length === 0}
			<p class="muted">
				Cadastre um ativo primeiro em <a href="/assets" class="inline-link">Ativos</a> para registrar
				lançamentos.
			</p>
		{:else}
			<RfTransactionForm
				action="?/addTransaction"
				submitLabel="Registrar lançamento"
				assets={data.assets}
				brokers={data.brokers}
				defaultDate={data.todayIso}
				error={form?.txError ?? null}
				success={form?.txSuccess ?? null}
			/>
		{/if}
	</section>

	<section class="card">
		<h2>Todos os Lançamentos</h2>

		{#if form?.txEditSuccess && !editingTx}
			<p class="alert alert--success">{form.txEditSuccess}</p>
		{/if}

		{#if editingTx}
			<div class="tx-edit-box">
				<h3>
					Editando lançamento #{editingTx.id} — {editingTx.assetName ?? ''} ({isoToBrDate(
						editingTx.date
					)})
				</h3>
				{#key editingTx.id}
					<RfTransactionForm
						action="?/updateTransaction"
						submitLabel="Salvar alterações"
						brokers={data.brokers}
						defaultDate={data.todayIso}
						initial={editingTx}
						error={form?.txEditError ?? null}
						onCancel={() => (editingTx = null)}
						onSuccess={() => (editingTx = null)}
					/>
				{/key}
			</div>
		{/if}

		{#if data.transactions.length === 0}
			<p class="muted empty">Nenhum lançamento registrado ainda.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Data</th>
							<th>Ativo</th>
							<th>Tipo</th>
							<th>Corretora</th>
							<th class="num-right">Qtd</th>
							<th class="num-right">Valor Bruto</th>
							<th class="num-right">IR</th>
							<th>Obs.</th>
							<th style="width: 1%"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.transactions as tx (tx.id)}
							<tr>
								<td class="num">{isoToBrDate(tx.date)}</td>
								<td>
									<a href="/assets/{tx.assetId}" class="asset-link">
										<strong>{tx.assetName}</strong>
									</a>
								</td>
								<td>
									<span
										class="badge"
										class:badge--accent={tx.type === 'BUY'}
										class:badge--positive={tx.type === 'COUPON' || tx.type === 'AMORTIZATION'}
										class:badge--warning={tx.type === 'SELL' || tx.type === 'MATURITY'}
									>
										{TRANSACTION_TYPE_LABELS[tx.type]}
									</span>
								</td>
								<td class="muted">{tx.brokerName ?? '—'}</td>
								<td class="num num-right">{tx.quantity ?? '—'}</td>
								<td class="num num-right">{tx.grossAmountFormatted}</td>
								<td class="num num-right muted">{tx.taxAmountFormatted}</td>
								<td class="muted">{tx.notes ?? '—'}</td>
								<td>
									<div class="row-actions">
										<button
											class="btn btn--ghost-sm"
											type="button"
											onclick={() => (editingTx = tx)}
										>
											Editar
										</button>
										<form method="POST" action="?/deleteTransaction" use:enhance>
											<input type="hidden" name="id" value={tx.id} />
											<button class="btn btn--danger-ghost" type="submit">Remover</button>
										</form>
									</div>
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
	.page-head {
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
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}

	.tx-edit-box {
		margin: 0.75rem 0 1.25rem;
		padding: 1rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius);
		background: var(--accent-soft);
	}

	.tx-edit-box h3 {
		margin: 0 0 0.75rem;
		font-size: 0.95rem;
		color: var(--accent);
	}

	.row-actions {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.btn--ghost-sm {
		border-color: transparent;
		background: transparent;
		color: var(--accent);
		padding: 0.3rem 0.55rem;
	}

	.btn--ghost-sm:hover:not(:disabled) {
		background: var(--accent-soft);
	}

	.asset-link,
	.inline-link {
		color: var(--accent);
	}

	.asset-link:hover,
	.inline-link:hover {
		text-decoration: underline;
	}

	.empty {
		margin: 0.5rem 0 0;
	}
</style>
