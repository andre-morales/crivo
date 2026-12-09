<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, goto } from '$app/navigation';
	import { BILL_CYCLE_STATUS_LABELS } from '#lib/bills/labels';
	import { formatYearMonth } from '#lib/bills/year-month';
	import DeleteCycleConfirmDialog from '#lib/components/bills/DeleteCycleConfirmDialog.svelte';
	import Money from '#lib/components/format/Money.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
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

	let membersModal = $state(false);
	let closeCycleModal = $state(false);
	let updateReportConfirmOpen = $state(false);
	let deleteCycleConfirmOpen = $state(false);
	let updateReportFormEl = $state<HTMLFormElement | null>(null);

	const newEntryDrawer = createDisclosure({
		autoOpen: () => form?.entryError
	});

	afterNavigate(() => {
		membersModal = false;
		closeCycleModal = false;
		updateReportConfirmOpen = false;
		deleteCycleConfirmOpen = false;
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
	const isClosed = $derived(cycle.status === 'CLOSED');
	const evaluation = $derived(data.workspace.evaluation);
	const entryCount = $derived(data.workspace.entries.length);
	const activePaymentMethods = $derived(
		data.workspace.paymentMethods.filter((method) => method.active)
	);
	const missingIncomeMembers = $derived(
		isClosed
			? []
			: data.workspace.cycleMembers.filter(
					(member) =>
						member.participates && member.incomeCapPercent !== null && member.income === null
				)
	);
	const memberNameById = $derived(
		new Map(data.workspace.allMembers.map((member) => [member.id, member.name]))
	);

	/**
	 * Navigate to another monthly rateio cycle when changing the cycle selector.
	 */
	async function handleCycleChange(event: Event): Promise<void> {
		const month = (event.currentTarget as HTMLSelectElement).value;
		await goto(`/bills/month/${encodeURIComponent(month)}`);
	}
</script>

<section class="page-head">
	<div>
		<div class="title-row">
			<h1>Rateio — {formatYearMonth(cycle.referenceMonth)}</h1>
			<span class="badge" class:badge--positive={!isClosed}>
				{BILL_CYCLE_STATUS_LABELS[cycle.status]}
			</span>
			{#if isClosed && data.report}
				<span class="badge">Relatório v{data.report.reportVersion}</span>
			{/if}
		</div>
		{#if isClosed && cycle.closedDate}
			<p class="muted">
				Fechado em {isoToBrDate(cycle.closedDate)}
				{#if cycle.notes}
					— {cycle.notes}
				{/if}
			</p>
		{:else if cycle.notes}
			<p class="muted">{cycle.notes}</p>
		{/if}
	</div>

	<div class="head-controls">
		<label class="field cycle-picker">
			<span>Ciclo</span>
			<select class="input input--lg" value={cycle.referenceMonth} onchange={handleCycleChange}>
				{#each data.cycles as item (item.id)}
					<option value={item.referenceMonth}>
						{formatYearMonth(item.referenceMonth)} ({BILL_CYCLE_STATUS_LABELS[item.status]})
					</option>
				{/each}
			</select>
		</label>

		{#if !isClosed}
			<CollapsibleToggle
				size="lg"
				disclosure={newEntryDrawer}
				closedLabel="+ Novo lançamento"
				openLabel="Fechar lançamento"
			/>
		{/if}

		<a
			href="/print/bills/month/{cycle.referenceMonth}"
			target="_blank"
			rel="noopener noreferrer"
			class={['btn', 'btn--lg', isClosed ? 'btn--filled' : 'btn--outlined']}
		>
			Ver relatório
		</a>

		{#if isClosed && data.report?.isOutdated}
			<button
				class="btn btn--outlined btn--lg"
				type="button"
				onclick={() => (updateReportConfirmOpen = true)}
			>
				Atualizar relatório
			</button>
		{/if}

		<button class="btn btn--outlined btn--lg" type="button" onclick={() => (membersModal = true)}>
			Rendas e tetos
		</button>
	</div>
</section>

{#key cycle.id}
	<div class="stack">
		{#if !isClosed}
			<CollapsibleCard disclosure={newEntryDrawer} title="Novo Lançamento">
				<EntryForm
					referenceMonth={cycle.referenceMonth}
					todayIso={data.todayIso}
					members={data.workspace.activeMembers}
					paymentMethods={activePaymentMethods}
					action="?/createEntry"
					submitLabel="Registrar lançamento"
					error={form?.entryError ?? null}
				/>
			</CollapsibleCard>
		{/if}

		{#if evaluation}
			<section class="kpi-grid">
				<article class="card kpi">
					<span class="kpi__label">Total Compartilhado</span>
					<strong class="kpi__value"><Money value={evaluation.totalSharedGross} /></strong>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Reembolsos / Créditos</span>
					<strong class="kpi__value positive"><Money value={evaluation.totalInflows} /></strong>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Total Pessoal</span>
					<strong class="kpi__value"><Money value={evaluation.totalPersonal} /></strong>
				</article>
				<article class="card kpi">
					<span class="kpi__label">Lançamentos</span>
					<strong class="kpi__value num">{entryCount}</strong>
				</article>
			</section>

			<RateioSummarySection {evaluation} {memberNameById} />
		{/if}

		<EntriesTableCard
			entries={data.workspace.entries}
			referenceMonth={cycle.referenceMonth}
			todayIso={data.todayIso}
			activeMembers={data.workspace.activeMembers}
			allMembers={data.workspace.allMembers}
			paymentMethods={data.workspace.paymentMethods}
			{isClosed}
			editError={form?.editEntryError ?? null}
		/>

		<section class="control-row">
			<button
				class="btn btn--text btn--danger btn--lg"
				type="button"
				onclick={() => {
					deleteCycleConfirmOpen = true;
				}}
			>
				{isClosed ? 'Excluir fechamento permanentemente' : 'Excluir ciclo permanentemente'}
			</button>
			{#if !isClosed}
				<button
					class="btn btn--text btn--lg"
					type="button"
					onclick={() => (closeCycleModal = true)}
				>
					Fechar rateio
				</button>
			{/if}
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
			<Callout variant="error">{form.membersError}</Callout>
		{/if}
		<CycleMembersCard
			cycleId={cycle.id}
			cycleMembers={data.workspace.cycleMembers}
			{isClosed}
			onSaved={() => (membersModal = false)}
			onCancel={() => (membersModal = false)}
		/>
	</ModalDialog>

	{#if !isClosed}
		<ModalDialog
			open={closeCycleModal}
			title="Fechar rateio mensal"
			onClose={() => (closeCycleModal = false)}
		>
			{#snippet subtitle()}
				Ao fechar, os lançamentos de {formatYearMonth(cycle.referenceMonth)} ficarão bloqueados e um relatório
				de fechamento será gerado.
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
					<DateInput size="lg" name="closedDate" value={data.todayIso} required />
				</label>
				<label class="field">
					<span>Observações do fechamento (opcional)</span>
					<input
						class="input input--lg"
						name="notes"
						type="text"
						value={cycle.notes ?? ''}
						placeholder="Ex: Fechado após confirmação da energia"
					/>
				</label>
				<div class="modal-form__actions">
					<button
						class="btn btn--outlined btn--lg"
						type="button"
						onclick={() => (closeCycleModal = false)}
					>
						Cancelar
					</button>
					<button
						class="btn btn--filled btn--lg"
						type="submit"
						disabled={(evaluation?.pendingEntryCount ?? 0) > 0}
					>
						Confirmar fechamento
					</button>
				</div>
			</form>
		</ModalDialog>
	{:else if data.report?.isOutdated}
		<form
			bind:this={updateReportFormEl}
			method="POST"
			action="?/updateReport"
			use:enhance={() =>
				async ({ update }) => {
					updateReportConfirmOpen = false;
					await update();
				}}
			class="hidden-form"
		></form>

		<ConfirmDialog
			open={updateReportConfirmOpen}
			title="Atualizar relatório"
			confirmLabel="Atualizar para v{data.currentReportVersion}"
			onCancel={() => (updateReportConfirmOpen = false)}
			onConfirm={() => {
				updateReportFormEl?.requestSubmit();
			}}
		>
			Regerar o relatório de <strong>{formatYearMonth(cycle.referenceMonth)}</strong> do formato
			<strong>v{data.report.reportVersion}</strong> para
			<strong>v{data.currentReportVersion}</strong>?
			<br />
			<br />
			O relatório será gerado novamente usando os dados e as regras de cálculo atuais, substituindo o
			relatório salvo anteriormente.
		</ConfirmDialog>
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

	.hidden-form {
		display: none;
	}
</style>
