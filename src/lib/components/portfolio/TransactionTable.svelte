<script lang="ts">
	import { enhance } from '$app/forms';
	import Money from '#lib/components/format/Money.svelte';
	import { formatPU, formatQuantity } from '#lib/utils/decimal';
	import { formatIndexerRate, TRANSACTION_TYPE_LABELS } from '#lib/finance/labels';
	import type { TransactionRow } from '#lib/server/portfolio/loader';
	import { isoToBrDate } from '#lib/utils/date';

	interface Props {
		transactions: readonly TransactionRow[];
		showAsset?: boolean;
		showUnitPrice?: boolean;
		showFee?: boolean;
		showContractedRate?: boolean;
		quantityHeader?: string;
		emptyMessage?: string;
		deleteAction?: string;
		onEdit: (tx: TransactionRow) => void;
	}

	const {
		transactions,
		showAsset = false,
		showUnitPrice = false,
		showFee = false,
		showContractedRate = false,
		quantityHeader = 'Qtd',
		emptyMessage = 'Nenhum lançamento registrado ainda.',
		deleteAction = '?/deleteTransaction',
		onEdit
	}: Props = $props();
</script>

{#if transactions.length === 0}
	<p class="muted empty">{emptyMessage}</p>
{:else}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Data</th>
					{#if showAsset}
						<th>Ativo</th>
					{/if}
					<th>Tipo</th>
					<th class="num-right">{quantityHeader}</th>
					{#if showUnitPrice}
						<th class="num-right">Cotação / PU</th>
					{/if}
					<th class="num-right">Valor Bruto</th>
					<th class="num-right">IR</th>
					{#if showFee}
						<th class="num-right">Taxas</th>
					{/if}
					{#if showContractedRate}
						<th>Taxa Lote</th>
					{/if}
					<th>Obs.</th>
					<th class="col-actions"></th>
				</tr>
			</thead>
			<tbody>
				{#each transactions as tx (tx.id)}
					<tr>
						<td class="num">{isoToBrDate(tx.date)}</td>
						{#if showAsset}
							<td>
								<a href="/investments/assets/{tx.assetId}" class="asset-link">
									<strong>{tx.assetName}</strong>
								</a>
							</td>
						{/if}
						<td>
							<span
								class="badge"
								class:badge--accent={tx.type === 'BUY' || tx.type === 'SPLIT'}
								class:badge--positive={tx.type === 'COUPON' ||
									tx.type === 'AMORTIZATION' ||
									tx.type === 'DIVIDEND' ||
									tx.type === 'JCP'}
								class:badge--warning={tx.type === 'SELL' ||
									tx.type === 'MATURITY' ||
									tx.type === 'COME_COTAS'}
							>
								{TRANSACTION_TYPE_LABELS[tx.type]}
							</span>
						</td>
						<td class="num num-right">
							{#if tx.type === 'SPLIT'}
								{tx.splitRatio ? `×${formatQuantity(tx.splitRatio).replace('.', ',')}` : '—'}
							{:else}
								{tx.quantity ? formatQuantity(tx.quantity) : '—'}
							{/if}
						</td>
						{#if showUnitPrice}
							<td class="num num-right">{tx.unitPrice ? formatPU(tx.unitPrice) : '—'}</td>
						{/if}
						<td class="num num-right"><Money value={tx.grossAmount} /></td>
						<td class="num num-right muted"><Money value={tx.taxAmount} /></td>
						{#if showFee}
							<td class="num num-right muted"><Money value={tx.feeAmount} /></td>
						{/if}
						{#if showContractedRate}
							<td class="num muted">
								{tx.contractedRate && tx.indexer
									? formatIndexerRate(tx.indexer, tx.contractedRate)
									: '—'}
							</td>
						{/if}
						<td class="muted">{tx.notes ?? '—'}</td>
						<td>
							<div class="row-actions">
								<button
									class="btn btn--text btn--sm"
									type="button"
									onclick={() => {
										onEdit(tx);
									}}
								>
									Editar
								</button>
								<form method="POST" action={deleteAction} use:enhance>
									<input type="hidden" name="id" value={tx.id} />
									<button class="btn btn--text btn--danger btn--sm" type="submit"> Remover </button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style lang="scss">
	@use 'tokens' as *;

	.row-actions {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.asset-link {
		color: $accent;
	}

	.asset-link:hover {
		text-decoration: underline;
	}

	.empty {
		margin: 0.5rem 0 0;
	}
</style>
