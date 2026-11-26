<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		RF_TRANSACTION_TYPES,
		TRANSACTION_TYPE_LABELS,
		type RfTransactionType
	} from '#lib/finance/labels';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let txType = $state<RfTransactionType>('BUY');
	let showQuantityFields = $derived(txType === 'BUY' || txType === 'SELL' || txType === 'MATURITY');
	let showTaxField = $derived(txType !== 'BUY');
	let showContractedRateField = $derived(txType === 'BUY');
	let quantityRequired = $derived(txType === 'BUY' || txType === 'SELL');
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
			{#if form?.txError}
				<p class="alert alert--error">{form.txError}</p>
			{/if}
			{#if form?.txSuccess}
				<p class="alert alert--success">{form.txSuccess}</p>
			{/if}

			<form method="POST" action="?/addTransaction" use:enhance>
				<div class="form-grid">
					<label class="field span-2">
						<span>Ativo *</span>
						<select class="input" name="assetId" required>
							{#each data.assets as asset (asset.id)}
								<option value={asset.id}>{asset.name}</option>
							{/each}
						</select>
					</label>

					<label class="field">
						<span>Tipo *</span>
						<select class="input" name="type" bind:value={txType}>
							{#each RF_TRANSACTION_TYPES as typeOpt (typeOpt)}
								<option value={typeOpt}>{TRANSACTION_TYPE_LABELS[typeOpt]}</option>
							{/each}
						</select>
					</label>

					<label class="field">
						<span>Data *</span>
						<input class="input num" name="date" type="date" value={data.todayIso} required />
					</label>

					<label class="field">
						<span>Corretora (opcional)</span>
						<select class="input" name="brokerId">
							<option value="">Sem corretora</option>
							{#each data.brokers as broker (broker.id)}
								<option value={broker.id}>{broker.name}</option>
							{/each}
						</select>
					</label>

					{#if showQuantityFields}
						<label class="field">
							<span>Quantidade {quantityRequired ? '*' : '(vazio = tudo)'}</span>
							<input
								class="input num"
								name="quantity"
								type="text"
								inputmode="decimal"
								placeholder="Ex: 10"
								required={quantityRequired}
							/>
						</label>

						<label class="field">
							<span>PU / Preço Unitário</span>
							<input
								class="input num"
								name="unitPrice"
								type="text"
								inputmode="decimal"
								placeholder="Ex: 1000,00"
							/>
						</label>
					{/if}

					<label class="field">
						<span>Valor Bruto (R$) {showQuantityFields ? '' : '*'}</span>
						<input
							class="input num"
							name="grossAmount"
							type="text"
							inputmode="decimal"
							placeholder="Ex: 10000,00"
							required={!showQuantityFields}
						/>
					</label>

					{#if showTaxField}
						<label class="field">
							<span>IR Retido (R$)</span>
							<input
								class="input num"
								name="taxAmount"
								type="text"
								inputmode="decimal"
								placeholder="0,00"
							/>
						</label>
					{/if}

					<label class="field">
						<span>Taxas (R$)</span>
						<input
							class="input num"
							name="feeAmount"
							type="text"
							inputmode="decimal"
							placeholder="0,00"
						/>
					</label>

					{#if showContractedRateField}
						<label class="field">
							<span>Taxa do lote % (opcional)</span>
							<input
								class="input num"
								name="contractedRatePercent"
								type="text"
								inputmode="decimal"
								placeholder="Sobrescreve taxa padrão"
							/>
						</label>
					{/if}

					<label class="field span-2">
						<span>Observações (opcional)</span>
						<input class="input" name="notes" type="text" />
					</label>
				</div>

				<button class="btn btn--primary" type="submit">Registrar lançamento</button>
			</form>
		{/if}
	</section>

	<section class="card">
		<h2>Todos os Lançamentos</h2>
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
								<td class="num">{tx.date}</td>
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
									<form method="POST" action="?/deleteTransaction" use:enhance>
										<input type="hidden" name="id" value={tx.id} />
										<button class="btn btn--danger-ghost" type="submit">Remover</button>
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

	.form-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.span-2 {
		grid-column: span 2;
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

	@media (max-width: 640px) {
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
