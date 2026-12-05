<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { BILL_CYCLE_STATUS_LABELS } from '#lib/bills/labels';
	import { formatYearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import CollapsibleCard from '#lib/components/ui/CollapsibleCard.svelte';
	import CollapsibleToggle from '#lib/components/ui/CollapsibleToggle.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import { isoToBrDate } from '#lib/utils/date';
	import { createDisclosure } from '#lib/utils/disclosure.svelte';
	import type { ActionData, PageData } from './$types';
	import CycleMembersCard from './CycleMembersCard.svelte';
	import EntriesTableCard from './EntriesTableCard.svelte';
	import EntryForm from './EntryForm.svelte';
	import RateioSummarySection from './RateioSummarySection.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let openCycleModal = $state(false);
	let membersModal = $state(false);
	let closeCycleModal = $state(false);
	let deleteCycleConfirmOpen = $state(false);
	let deleteCycleFormEl = $state<HTMLFormElement | null>(null);
	const newEntryDrawer = createDisclosure({
		autoOpen: () => form?.entryError
	});

	$effect(() => {
		if (form?.cycleError) {
			openCycleModal = true;
		}
		if (form?.membersError) {
			membersModal = true;
		}
		if (form?.closeError) {
			closeCycleModal = true;
		}
	});

	const memberNameById = $derived(
		new Map(data.allMembers.map((member) => [member.id, member.name]))
	);
	const activePaymentMethods = $derived(data.paymentMethods.filter((method) => method.active));
	const cycle = $derived(data.activeCycle);
	const evaluation = $derived(data.evaluation);
	const isClosed = $derived(cycle?.status === 'CLOSED');
	const missingIncomeMembers = $derived(
		data.cycleMembers.filter(
			(member) => member.participates && member.incomeCapPercent !== null && member.income === null
		)
	);

	/**
	 * Navigate to a different monthly rateio cycle when changing the cycle selector.
	 */
	async function handleCycleChange(event: Event): Promise<void> {
		const month = (event.currentTarget as HTMLSelectElement).value;
		await goto(`/bills?month=${encodeURIComponent(month)}`);
	}
</script>

{#if data.activeMembers.length === 0}
	<section class="page-head">
		<div>
			<h1>Contas — Rateio Familiar</h1>
			<p class="muted">
				Configure participantes e meios de pagamento antes de abrir seu primeiro ciclo.
			</p>
		</div>
	</section>

	<section class="card empty-card">
		<h2>Nenhum participante ativo cadastrado</h2>
		<p class="muted">
			Adicione os integrantes da família (e opcionalmente renda padrão, teto % e cartões/VR) na
			página de Cadastros.
		</p>
		<a href="/bills/settings" class="btn btn--filled">Ir para Cadastros →</a>
	</section>
{:else if !cycle}
	<section class="page-head">
		<div>
			<h1>Contas — Rateio Familiar</h1>
			<p class="muted">Abra o primeiro ciclo mensal para começar a registrar despesas e contas.</p>
		</div>
	</section>

	{#if form?.cycleError}
		<p class="alert alert--error">{form.cycleError}</p>
	{/if}

	<section class="card">
		<h2>Abrir primeiro ciclo</h2>
		<form method="POST" action="?/openCycle" use:enhance class="form-grid open-grid">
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
			<div class="form-action">
				<button class="btn btn--filled" type="submit">Abrir ciclo</button>
			</div>
		</form>
	</section>
{:else}
	<section class="page-head">
		<div>
			<div class="title-row">
				<h1>Rateio — {formatYearMonth(cycle.referenceMonth)}</h1>
				<span class="badge" class:badge--positive={cycle.status === 'OPEN'}>
					{BILL_CYCLE_STATUS_LABELS[cycle.status]}
				</span>
			</div>
			{#if cycle.notes}
				<p class="muted">{cycle.notes}</p>
			{/if}
		</div>

		<div class="head-controls">
			<label class="field cycle-picker">
				<span>Ciclo</span>
				<select class="input" value={cycle.referenceMonth} onchange={handleCycleChange}>
					{#each data.cycles as item (item.id)}
						<option value={item.referenceMonth}>
							{formatYearMonth(item.referenceMonth)} ({BILL_CYCLE_STATUS_LABELS[item.status]})
						</option>
					{/each}
				</select>
			</label>

			{#if !isClosed}
				<CollapsibleToggle
					disclosure={newEntryDrawer}
					closedLabel="+ Novo lançamento"
					openLabel="Fechar lançamento"
				/>
			{/if}
			<button class="btn btn--outlined" type="button" onclick={() => (membersModal = true)}>
				Rendas e tetos
			</button>
			{#if !isClosed}
				<button class="btn btn--outlined" type="button" onclick={() => (closeCycleModal = true)}>
					Fechar rateio
				</button>
			{/if}
			<button class="btn btn--outlined" type="button" onclick={() => (openCycleModal = true)}>
				+ Abrir ciclo
			</button>
		</div>
	</section>

	{#if form?.deleteCycleError}
		<p class="alert alert--error">{form.deleteCycleError}</p>
	{/if}

	{#if isClosed}
		<p class="alert closed-banner">
			Ciclo fechado em {cycle.closedDate ? isoToBrDate(cycle.closedDate) : '—'}.
			<a href="/bills/history/{cycle.referenceMonth}" class="inline-link">
				Ver auditoria congelada →
			</a>
		</p>
	{/if}

	{#if form?.membersSuccess}
		<p class="alert alert--success">{form.membersSuccess}</p>
	{/if}
	{#if form?.entryError}
		<p class="alert alert--error">{form.entryError}</p>
	{/if}
	{#if form?.entrySuccess}
		<p class="alert alert--success">{form.entrySuccess}</p>
	{/if}

	<div class="stack">
		{#if !isClosed}
			<CollapsibleCard disclosure={newEntryDrawer} title="Novo Lançamento">
				<EntryForm
					referenceMonth={cycle.referenceMonth}
					todayIso={data.todayIso}
					members={data.activeMembers}
					paymentMethods={activePaymentMethods}
					action="?/createEntry&month={cycle.referenceMonth}"
					submitLabel="Registrar lançamento"
				/>
			</CollapsibleCard>
		{/if}

		{#if evaluation}
			<section class="kpi-grid">
				<article class="card kpi">
					<span class="kpi__label">Total Compartilhado</span>
					<strong class="kpi__value"><Money value={evaluation.totalSharedGross} /></strong>
					<span class="kpi__sub muted">Contas da casa, cartão e despesas diretas</span>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Reembolsos / Créditos</span>
					<strong class="kpi__value positive"><Money value={evaluation.totalInflows} /></strong>
					<span class="kpi__sub muted">Abatidos das obrigações compartilhadas</span>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Total Pessoal</span>
					<strong class="kpi__value"><Money value={evaluation.totalPersonal} /></strong>
					<span class="kpi__sub muted">Fora do teto protetivo de renda</span>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Lançamentos</span>
					<strong class="kpi__value num">{data.entries.length}</strong>
					<span class="kpi__sub muted">
						{#if evaluation.pendingEntryCount > 0}
							{evaluation.pendingEntryCount} pendente(s)
						{:else}
							Todos confirmados
						{/if}
					</span>
				</article>
			</section>

			<RateioSummarySection {evaluation} {memberNameById} />
		{/if}

		<EntriesTableCard
			entries={data.entries}
			referenceMonth={cycle.referenceMonth}
			todayIso={data.todayIso}
			activeMembers={data.activeMembers}
			allMembers={data.allMembers}
			paymentMethods={data.paymentMethods}
			{isClosed}
		/>

		<section class="danger-row">
			<form
				bind:this={deleteCycleFormEl}
				method="POST"
				action="?/deleteCycle"
				use:enhance={() =>
					async ({ update }) => {
						deleteCycleConfirmOpen = false;
						await update();
					}}
			>
				<input type="hidden" name="cycleId" value={cycle.id} />
				<button
					class="btn btn--text btn--danger"
					type="button"
					onclick={() => {
						deleteCycleConfirmOpen = true;
					}}
				>
					Excluir ciclo permanentemente
				</button>
			</form>
		</section>
	</div>

	<ModalDialog
		open={membersModal}
		title="Rendas e Tetos do Ciclo"
		size="lg"
		onClose={() => (membersModal = false)}
	>
		{#snippet subtitle()}
			Valores usados exclusivamente para o limite protetivo em {formatYearMonth(
				cycle.referenceMonth
			)}.
		{/snippet}
		{#if form?.membersError}
			<p class="alert alert--error">{form.membersError}</p>
		{/if}
		<CycleMembersCard
			cycleId={cycle.id}
			referenceMonth={cycle.referenceMonth}
			cycleMembers={data.cycleMembers}
			{isClosed}
			onSaved={() => (membersModal = false)}
			onCancel={() => (membersModal = false)}
		/>
	</ModalDialog>

	<ModalDialog
		open={closeCycleModal}
		title="Fechar rateio mensal"
		onClose={() => (closeCycleModal = false)}
	>
		{#snippet subtitle()}
			Ao fechar, o cálculo e os lançamentos de {formatYearMonth(cycle.referenceMonth)} ficam congelados
			em uma auditoria imutável.
		{/snippet}
		{#if form?.closeError}
			<p class="alert alert--error">{form.closeError}</p>
		{/if}
		{#if evaluation && evaluation.pendingEntryCount > 0}
			<p class="alert alert--error">
				Há <strong>{evaluation.pendingEntryCount}</strong> lançamento(s) pendente(s). Confirme ou remova
				antes de fechar este ciclo.
			</p>
		{/if}
		{#if evaluation?.allMembersCapped}
			<p class="alert alert--warning">
				<strong>Todos os participantes atingiram o teto de renda.</strong> Há um excedente não
				absorvido de <Money value={evaluation.unabsorbedExcess} />.
			</p>
		{/if}
		{#if missingIncomeMembers.length > 0}
			<p class="alert alert--warning">
				Membro(s) com teto (%) configurado sem renda informada neste ciclo:
				<strong>{missingIncomeMembers.map((m) => m.memberName).join(', ')}</strong>.
			</p>
		{/if}
		<form
			method="POST"
			action="?/closeCycle&month={cycle.referenceMonth}"
			use:enhance
			class="modal-form"
		>
			<input type="hidden" name="cycleId" value={cycle.id} />
			<label class="field">
				<span>Data de fechamento</span>
				<DateInput name="closedDate" value={data.todayIso} required />
			</label>
			<label class="field">
				<span>Observações do fechamento (opcional)</span>
				<input
					class="input"
					name="notes"
					type="text"
					value={cycle.notes ?? ''}
					placeholder="Ex: Fechado após confirmação da energia"
				/>
			</label>
			<div class="modal-form__actions">
				<button class="btn btn--outlined" type="button" onclick={() => (closeCycleModal = false)}>
					Cancelar
				</button>
				<button
					class="btn btn--filled"
					type="submit"
					disabled={(evaluation?.pendingEntryCount ?? 0) > 0}
				>
					Confirmar fechamento
				</button>
			</div>
		</form>
	</ModalDialog>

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
			action="?/openCycle&month={cycle.referenceMonth}"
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

	<ConfirmDialog
		open={deleteCycleConfirmOpen}
		title="Excluir ciclo"
		confirmLabel="Excluir ciclo"
		danger={true}
		onCancel={() => {
			deleteCycleConfirmOpen = false;
		}}
		onConfirm={() => {
			deleteCycleFormEl?.requestSubmit();
		}}
	>
		Excluir permanentemente o ciclo <strong>{formatYearMonth(cycle.referenceMonth)}</strong>, suas
		rendas/tetos e todos os <strong>{data.entries.length}</strong> lançamento(s) desta competência?
		{#if isClosed}
			A auditoria histórica congelada também será removida.
		{/if}
		Esta ação não pode ser desfeita.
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

	.title-row {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.head-controls {
		display: flex;
		align-items: flex-end;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.cycle-picker {
		min-width: 170px;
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

	.open-grid {
		margin-bottom: 0;
	}

	.form-action {
		display: flex;
		align-items: flex-end;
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

	.danger-row {
		display: flex;
		justify-content: flex-end;
	}
</style>
