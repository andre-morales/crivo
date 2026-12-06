<script lang="ts">
	import TransactionForm from '#lib/components/portfolio/TransactionForm.svelte';
	import TransactionTable from '#lib/components/portfolio/TransactionTable.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import type { TransactionRow } from '#lib/server/portfolio/loader';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let editingTx = $state<TransactionRow | null>(null);
</script>

<section class="page-head">
	<div>
		<h1>Lançamentos</h1>
		<p class="muted">
			Registro global de compras, proventos, cupons, amortizações, vendas, come-cotas e
			desdobramentos.
		</p>
	</div>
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
			<TransactionForm
				action="?/addTransaction"
				submitLabel="Registrar lançamento"
				assets={data.assets}
				defaultDate={data.todayIso}
				error={form?.txError ?? null}
				success={form?.txSuccess ?? null}
			/>
		{/if}
	</section>

	<section class="card">
		<h2>Todos os Lançamentos</h2>

		{#if form?.txEditSuccess && !editingTx}
			<Callout variant="success">{form.txEditSuccess}</Callout>
		{/if}

		{#if editingTx}
			<div class="tx-edit-box">
				<h3>
					Editando lançamento #{editingTx.id} — {editingTx.assetName ?? ''} ({isoToBrDate(
						editingTx.date
					)})
				</h3>
				{#key editingTx.id}
					<TransactionForm
						action="?/updateTransaction"
						submitLabel="Salvar alterações"
						defaultDate={data.todayIso}
						initial={editingTx}
						error={form?.txEditError ?? null}
						onCancel={() => (editingTx = null)}
						onSuccess={() => (editingTx = null)}
					/>
				{/key}
			</div>
		{/if}

		<TransactionTable
			transactions={data.transactions}
			showAsset
			onEdit={(tx: TransactionRow) => {
				editingTx = tx;
			}}
		/>
	</section>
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

	h2 {
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}

	.tx-edit-box {
		margin: 0.75rem 0 1.25rem;
		padding: 1rem;
		border: 1px solid $accent;
		border-radius: $card-radius;
		background: $accent-soft;
	}

	.tx-edit-box h3 {
		margin: 0 0 0.75rem;
		font-size: 0.95rem;
		color: $accent;
	}
</style>
