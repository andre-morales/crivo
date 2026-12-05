<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatYearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import type { ClosedCycleHistoryItem } from '#lib/server/bills/history';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let pendingDeleteItem = $state<ClosedCycleHistoryItem | null>(null);
	let deleteFormEl = $state<HTMLFormElement | null>(null);
</script>

<section class="page-head">
	<div>
		<h1>Histórico de Fechamentos</h1>
		<p class="muted">
			Auditorias imutáveis de ciclos encerrados. Alterações futuras em membros ou meios de pagamento
			não modificam fechamentos passados.
		</p>
	</div>
</section>

{#if form?.error}
	<p class="alert alert--error">{form.error}</p>
{/if}
{#if form?.success}
	<p class="alert alert--success">{form.success}</p>
{/if}

<section class="card">
	<h2 class="section-title">Ciclos fechados ({data.cycles.length})</h2>
	{#if data.cycles.length === 0}
		<p class="muted empty">
			Nenhum ciclo foi fechado ainda. Quando o mês estiver conferido em
			<a href="/bills" class="inline-link">Rateio</a>, use <strong>Fechar rateio</strong> para gerar a
			auditoria.
		</p>
	{:else}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Mês</th>
						<th>Fechado em</th>
						<th class="num-right">Lançamentos</th>
						<th class="num-right">Total compartilhado</th>
						<th class="num-right">Total pessoal</th>
						<th>Teto aplicado</th>
						<th class="col-actions"></th>
					</tr>
				</thead>
				<tbody>
					{#each data.cycles as item (item.cycleId)}
						<tr>
							<td>
								<strong class="num">{formatYearMonth(item.referenceMonth)}</strong>
								{#if item.notes}
									<div class="sub muted">{item.notes}</div>
								{/if}
							</td>
							<td class="num muted">
								{item.closedDate ? isoToBrDate(item.closedDate) : '—'}
							</td>
							<td class="num num-right">{item.entryCount}</td>
							<td class="num num-right"><Money value={item.totalSharedGross} /></td>
							<td class="num num-right"><Money value={item.totalPersonal} /></td>
							<td>
								{#if item.cappedMemberNames.length === 0}
									<span class="muted">—</span>
								{:else}
									<div class="badges">
										{#each item.cappedMemberNames as name (name)}
											<span class="badge badge--warning">{name}</span>
										{/each}
									</div>
								{/if}
							</td>
							<td>
								<div class="row-actions">
									<a href="/bills/history/{item.referenceMonth}" class="inline-link">
										Ver auditoria →
									</a>
									<button
										type="button"
										class="btn btn--text btn--danger btn--sm"
										onclick={() => {
											pendingDeleteItem = item;
										}}
									>
										Excluir
									</button>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<form
	bind:this={deleteFormEl}
	method="POST"
	action="?/deleteCycle"
	use:enhance={() =>
		async ({ update }) => {
			pendingDeleteItem = null;
			await update();
		}}
	class="hidden-form"
>
	<input type="hidden" name="cycleId" value={pendingDeleteItem?.cycleId ?? ''} />
</form>

<ConfirmDialog
	open={pendingDeleteItem !== null}
	title="Excluir fechamento"
	confirmLabel="Excluir fechamento"
	danger={true}
	onCancel={() => {
		pendingDeleteItem = null;
	}}
	onConfirm={() => {
		deleteFormEl?.requestSubmit();
	}}
>
	{#if pendingDeleteItem}
		Excluir permanentemente o fechamento de
		<strong>{formatYearMonth(pendingDeleteItem.referenceMonth)}</strong>, sua auditoria congelada e
		os <strong>{pendingDeleteItem.entryCount}</strong> lançamento(s) desse mês? Esta ação não pode ser
		desfeita.
	{/if}
</ConfirmDialog>

<style>
	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
	}

	.section-title {
		margin: 0 0 0.85rem;
		font-size: 1.1rem;
	}

	.sub {
		font-size: 0.8rem;
		margin-top: 0.15rem;
	}

	.badges {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}

	.empty {
		margin: 0;
		font-size: 0.92rem;
	}

	.row-actions {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
		white-space: nowrap;
	}

	.hidden-form {
		display: none;
	}
</style>
