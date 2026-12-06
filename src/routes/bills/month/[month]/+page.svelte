<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, goto } from '$app/navigation';
	import { BILL_CYCLE_STATUS_LABELS } from '#lib/bills/labels';
	import { formatCycleSummaryText } from '#lib/bills/snapshot';
	import { formatYearMonth } from '#lib/bills/year-month';
	import DeleteCycleConfirmDialog from '#lib/components/bills/DeleteCycleConfirmDialog.svelte';
	import Money from '#lib/components/format/Money.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import CollapsibleCard from '#lib/components/ui/CollapsibleCard.svelte';
	import CollapsibleToggle from '#lib/components/ui/CollapsibleToggle.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import { isoToBrDate } from '#lib/utils/date';
	import { createDisclosure } from '#lib/utils/disclosure.svelte';
	import type { ActionData, PageData } from './$types';
	import ClosedCycleDetails from './ClosedCycleDetails.svelte';
	import CycleMembersCard from './CycleMembersCard.svelte';
	import EntriesTableCard from './EntriesTableCard.svelte';
	import EntryForm from './EntryForm.svelte';
	import RateioSummarySection from './RateioSummarySection.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let membersModal = $state(false);
	let closeCycleModal = $state(false);
	let deleteCycleConfirmOpen = $state(false);
	let copied = $state(false);
	let copyFailed = $state(false);

	const newEntryDrawer = createDisclosure({
		autoOpen: () => form?.entryError
	});

	afterNavigate(() => {
		membersModal = false;
		closeCycleModal = false;
		deleteCycleConfirmOpen = false;
		copied = false;
		copyFailed = false;
	});

	$effect(() => {
		if (form?.membersError) {
			membersModal = true;
		}
		if (form?.closeError) {
			closeCycleModal = true;
		}
	});

	const cycle = $derived(data.cycle);
	const isClosed = $derived(data.mode === 'CLOSED');
	const evaluation = $derived(
		data.mode === 'CLOSED' ? data.snapshot.evaluation : data.workspace.evaluation
	);
	const entryCount = $derived(
		data.mode === 'CLOSED' ? data.snapshot.entries.length : data.workspace.entries.length
	);
	const activePaymentMethods = $derived(
		data.mode === 'OPEN' ? data.workspace.paymentMethods.filter((method) => method.active) : []
	);
	const missingIncomeMembers = $derived(
		data.mode === 'OPEN'
			? data.workspace.cycleMembers.filter(
					(member) =>
						member.participates && member.incomeCapPercent !== null && member.income === null
				)
			: []
	);
	const memberNameById = $derived.by(() => {
		if (data.mode === 'CLOSED') {
			return new Map([
				...data.snapshot.cycleMembers.map((m): [number, string] => [m.memberId, m.memberName]),
				...data.snapshot.evaluation.members.map((m): [number, string] => [m.memberId, m.memberName])
			]);
		}
		return new Map(data.workspace.allMembers.map((member) => [member.id, member.name]));
	});

	/**
	 * Navigate to another monthly rateio cycle when changing the cycle selector.
	 */
	async function handleCycleChange(event: Event): Promise<void> {
		const month = (event.currentTarget as HTMLSelectElement).value;
		await goto(`/bills/month/${encodeURIComponent(month)}`);
	}

	/**
	 * Copy the plain-text rateio summary of a closed audit to the system clipboard.
	 */
	async function copySummary(): Promise<void> {
		if (data.mode !== 'CLOSED') return;
		copyFailed = false;
		try {
			await navigator.clipboard.writeText(formatCycleSummaryText(data.snapshot));
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 2500);
		} catch {
			copyFailed = true;
		}
	}
</script>

<section class="page-head">
	<div>
		<div class="title-row">
			<h1>Rateio — {formatYearMonth(cycle.referenceMonth)}</h1>
			<span class="badge" class:badge--positive={!isClosed}>
				{BILL_CYCLE_STATUS_LABELS[cycle.status]}
			</span>
		</div>
		{#if data.mode === 'CLOSED'}
			<p class="muted">
				Fechado em {isoToBrDate(data.snapshot.closedDate)}
				{#if data.snapshot.notes}
					— {data.snapshot.notes}
				{/if}
			</p>
		{:else if cycle.notes}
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

		{#if data.mode === 'OPEN'}
			<CollapsibleToggle
				disclosure={newEntryDrawer}
				closedLabel="+ Novo lançamento"
				openLabel="Fechar lançamento"
			/>
			<button class="btn btn--outlined" type="button" onclick={() => (membersModal = true)}>
				Rendas e tetos
			</button>
		{:else}
			<button class="btn btn--filled" type="button" onclick={copySummary}>
				{copied ? 'Resumo copiado!' : 'Copiar resumo'}
			</button>
		{/if}
	</div>
</section>

{#if form?.deleteCycleError}
	<Callout variant="error">{form.deleteCycleError}</Callout>
{/if}
{#if copyFailed}
	<Callout variant="error">
		Não foi possível copiar automaticamente. Verifique as permissões da área de transferência.
	</Callout>
{/if}
{#if form?.membersSuccess}
	<Callout variant="success">{form.membersSuccess}</Callout>
{/if}
{#if form?.entryError}
	<Callout variant="error">{form.entryError}</Callout>
{/if}
{#if form?.entrySuccess}
	<Callout variant="success">{form.entrySuccess}</Callout>
{/if}

{#key cycle.id}
	<div class="stack">
		{#if data.mode === 'OPEN'}
			<CollapsibleCard disclosure={newEntryDrawer} title="Novo Lançamento">
				<EntryForm
					referenceMonth={cycle.referenceMonth}
					todayIso={data.todayIso}
					members={data.workspace.activeMembers}
					paymentMethods={activePaymentMethods}
					action="?/createEntry"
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
					<strong class="kpi__value num">{entryCount}</strong>
					<span class="kpi__sub muted">
						{#if isClosed}
							Registro congelado no fechamento
						{:else if evaluation.pendingEntryCount > 0}
							{evaluation.pendingEntryCount} pendente(s)
						{:else}
							Todos confirmados
						{/if}
					</span>
				</article>
			</section>

			<RateioSummarySection {evaluation} {memberNameById} />
		{/if}

		{#if data.mode === 'OPEN'}
			<EntriesTableCard
				entries={data.workspace.entries}
				referenceMonth={cycle.referenceMonth}
				todayIso={data.todayIso}
				activeMembers={data.workspace.activeMembers}
				allMembers={data.workspace.allMembers}
				paymentMethods={data.workspace.paymentMethods}
				isClosed={false}
			/>
		{:else}
			<ClosedCycleDetails snapshot={data.snapshot} />
		{/if}

		<section class="control-row">
			<button
				class="btn btn--text btn--danger"
				type="button"
				onclick={() => {
					deleteCycleConfirmOpen = true;
				}}
			>
				{isClosed ? 'Excluir fechamento permanentemente' : 'Excluir ciclo permanentemente'}
			</button>
			{#if data.mode === 'OPEN'}
				<button class="btn btn--text" type="button" onclick={() => (closeCycleModal = true)}>
					Fechar rateio
				</button>
			{/if}
		</section>
	</div>

	{#if data.mode === 'OPEN'}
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
				<Callout variant="error">{form.membersError}</Callout>
			{/if}
			<CycleMembersCard
				cycleId={cycle.id}
				cycleMembers={data.workspace.cycleMembers}
				isClosed={false}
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
				Ao fechar, o cálculo e os lançamentos de {formatYearMonth(cycle.referenceMonth)} ficarão congelados.
			{/snippet}
			{#if form?.closeError}
				<Callout variant="error">{form.closeError}</Callout>
			{/if}
			{#if evaluation && evaluation.pendingEntryCount > 0}
				<Callout variant="error">
					Há <strong>{evaluation.pendingEntryCount}</strong> lançamentos pendentes. Confirme ou remova
					antes de fechar este ciclo.
				</Callout>
			{/if}
			{#if evaluation?.allMembersCapped}
				<Callout variant="warning">
					<strong>Todos os participantes atingiram o teto de renda.</strong> Há um excedente não
					absorvido de <Money value={evaluation.unabsorbedExcess} />.
				</Callout>
			{/if}
			{#if missingIncomeMembers.length > 0}
				<Callout variant="warning">
					Membro(s) com teto (%) configurado sem renda informada neste ciclo:
					<strong>{missingIncomeMembers.map((m) => m.memberName).join(', ')}</strong>.
				</Callout>
			{/if}
			<form method="POST" action="?/closeCycle" use:enhance class="modal-form">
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
	{/if}

	<DeleteCycleConfirmDialog
		cycle={deleteCycleConfirmOpen
			? {
					referenceMonth: cycle.referenceMonth,
					status: cycle.status,
					entryCount
				}
			: null}
		onClose={() => {
			deleteCycleConfirmOpen = false;
		}}
	/>
{/key}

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

	.control-row {
		display: flex;
		justify-content: flex-end;
	}
</style>
