<script lang="ts">
	import { enhance } from '$app/forms';
	import { BILL_CYCLE_STATUS_LABELS } from '#lib/bills/labels';
	import { formatYearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { BillCycleOverviewItem } from '#lib/server/bills/history';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	type CycleFilter = 'OPEN' | 'CLOSED' | 'ALL';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let statusFilter = $state<CycleFilter>('OPEN');
	let openCycleModal = $state(false);
	let pendingDeleteItem = $state<BillCycleOverviewItem | null>(null);
	let deleteFormEl = $state<HTMLFormElement | null>(null);

	$effect(() => {
		if (form?.cycleError) {
			openCycleModal = true;
		}
	});

	const openCount = $derived(data.cycles.filter((item) => item.status === 'OPEN').length);
	const closedCount = $derived(data.cycles.filter((item) => item.status === 'CLOSED').length);

	const filterOptions = $derived<ReadonlyArray<{ value: CycleFilter; label: string }>>([
		{ value: 'OPEN', label: `Abertos (${openCount})` },
		{ value: 'CLOSED', label: `Fechados (${closedCount})` },
		{ value: 'ALL', label: `Todos (${data.cycles.length})` }
	]);

	const filteredCycles = $derived(
		statusFilter === 'ALL'
			? data.cycles
			: data.cycles.filter((item) => item.status === statusFilter)
	);

	/**
	 * Switch the active cycle status filter on the dashboard.
	 */
	function handleFilterChange(next: CycleFilter): void {
		statusFilter = next;
	}
</script>

<section class="page-head">
	<div>
		<h1>Contas — Dashboard</h1>
		<p class="muted">Acompanhe os ciclos de rateio abertos e o histórico de fechamentos.</p>
	</div>

	{#if data.hasActiveMembers}
		<div class="head-controls">
			<button class="btn btn--filled" type="button" onclick={() => (openCycleModal = true)}>
				+ Abrir ciclo
			</button>
		</div>
	{/if}
</section>

{#if form?.error}
	<p class="alert alert--error">{form.error}</p>
{/if}
{#if form?.success}
	<p class="alert alert--success">{form.success}</p>
{/if}

{#if !data.hasActiveMembers}
	<section class="card empty-card">
		<h2>Nenhum participante ativo cadastrado</h2>
		<p class="muted">
			Adicione os integrantes da família (e opcionalmente renda padrão, teto % e cartões/VR) na
			página de Cadastros antes de abrir o primeiro ciclo.
		</p>
		<a href="/bills/settings" class="btn btn--filled">Ir para Cadastros →</a>
	</section>
{:else}
	<section class="card">
		<div class="section-head">
			<h2>Rateios ({filteredCycles.length})</h2>
			<SegmentedControl
				options={filterOptions}
				value={statusFilter}
				onChange={handleFilterChange}
			/>
		</div>

		{#if data.cycles.length === 0}
			<p class="muted empty">
				Nenhum ciclo de rateio aberto ainda. Clique em <strong>+ Abrir ciclo</strong> para começar.
			</p>
		{:else if filteredCycles.length === 0}
			<p class="muted empty">
				{#if statusFilter === 'OPEN'}
					Nenhum ciclo aberto no momento. Use <strong>+ Abrir ciclo</strong> para iniciar um novo mês
					ou alterne o filtro para ver os fechados.
				{:else}
					Nenhum ciclo fechado ainda. Quando um mês estiver conferido, use
					<strong>Fechar rateio</strong> dentro do ciclo para gerar a auditoria.
				{/if}
			</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Mês</th>
							<th>Status</th>
							<th class="num-right">Lançamentos</th>
							<th class="num-right">Total compartilhado</th>
							<th class="num-right">Total pessoal</th>
							<th>Teto aplicado</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each filteredCycles as item (item.cycleId)}
							<tr>
								<td>
									<a href="/bills/month/{item.referenceMonth}" class="cycle-link">
										<strong class="num">{formatYearMonth(item.referenceMonth)}</strong>
									</a>
									{#if item.notes}
										<div class="sub muted">{item.notes}</div>
									{/if}
								</td>
								<td>
									<span class="badge" class:badge--positive={item.status === 'OPEN'}>
										{BILL_CYCLE_STATUS_LABELS[item.status]}
									</span>
									{#if item.status === 'CLOSED' && item.closedDate}
										<div class="sub muted">Fechado em {isoToBrDate(item.closedDate)}</div>
									{/if}
								</td>
								<td class="num num-right">
									<div>{item.entryCount}</div>
									{#if item.status === 'OPEN' && item.pendingEntryCount > 0}
										<div class="sub muted">{item.pendingEntryCount} pendente(s)</div>
									{/if}
								</td>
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
										<a href="/bills/month/{item.referenceMonth}" class="inline-link">
											{item.status === 'OPEN' ? 'Abrir →' : 'Ver auditoria →'}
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

	<ModalDialog
		open={openCycleModal}
		title="Abrir novo ciclo mensal"
		onClose={() => (openCycleModal = false)}
	>
		{#if form?.cycleError}
			<p class="alert alert--error">{form.cycleError}</p>
		{/if}
		<form
			method="POST"
			action="?/openCycle"
			use:enhance={() =>
				async ({ result, update }) => {
					await update();
					if (result.type === 'redirect' || result.type === 'success') {
						openCycleModal = false;
					}
				}}
			class="modal-form"
		>
			<label class="field">
				<span>Mês de referência</span>
				<input
					class="input num"
					name="referenceMonth"
					type="month"
					value={data.currentYearMonth}
					required
				/>
			</label>
			<label class="field">
				<span>Observações (opcional)</span>
				<input class="input" name="notes" type="text" placeholder="Ex: Fechamento de dezembro" />
			</label>
			<div class="modal-form__actions">
				<button class="btn btn--outlined" type="button" onclick={() => (openCycleModal = false)}>
					Cancelar
				</button>
				<button class="btn btn--filled" type="submit">Abrir ciclo</button>
			</div>
		</form>
	</ModalDialog>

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
		title={pendingDeleteItem?.status === 'CLOSED' ? 'Excluir fechamento' : 'Excluir ciclo'}
		confirmLabel={pendingDeleteItem?.status === 'CLOSED' ? 'Excluir fechamento' : 'Excluir ciclo'}
		danger={true}
		onCancel={() => {
			pendingDeleteItem = null;
		}}
		onConfirm={() => {
			deleteFormEl?.requestSubmit();
		}}
	>
		{#if pendingDeleteItem}
			Excluir permanentemente o {pendingDeleteItem.status === 'CLOSED' ? 'fechamento' : 'ciclo'} de
			<strong>{formatYearMonth(pendingDeleteItem.referenceMonth)}</strong>, suas rendas/tetos e os
			<strong>{pendingDeleteItem.entryCount}</strong> lançamento(s) desse mês?
			{#if pendingDeleteItem.status === 'CLOSED'}
				A auditoria histórica congelada também será removida.
			{/if}
			Esta ação não pode ser desfeita.
		{/if}
	</ConfirmDialog>
{/if}

<style>
	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
	}

	.head-controls {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.empty-card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.65rem;
	}

	.empty-card h2,
	.empty-card p {
		margin: 0;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.85rem;
	}

	.section-head h2 {
		margin: 0;
		font-size: 1.1rem;
	}

	.cycle-link {
		color: var(--accent);
	}

	.cycle-link:hover {
		text-decoration: underline;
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

	.modal-form {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.modal-form__actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 0.25rem;
	}

	.hidden-form {
		display: none;
	}
</style>
