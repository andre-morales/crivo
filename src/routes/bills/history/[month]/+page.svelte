<script lang="ts">
	import { enhance } from '$app/forms';
	import { BILL_ENTRY_KIND_LABELS, BILL_SPLIT_SCOPE_LABELS } from '#lib/bills/labels';
	import { formatCycleSummaryText, type SnapshotEntry } from '#lib/bills/snapshot';
	import { formatYearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import { HUNDRED } from '#lib/finance/decimal';
	import { isoToBrDate } from '#lib/utils/date';
	import RateioSummarySection from '../../RateioSummarySection.svelte';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let copied = $state(false);
	let copyFailed = $state(false);
	let deleteConfirmOpen = $state(false);
	let deleteFormEl = $state<HTMLFormElement | null>(null);

	const memberNameById = $derived(
		new Map([
			...data.snapshot.cycleMembers.map((m): [number, string] => [m.memberId, m.memberName]),
			...data.snapshot.evaluation.members.map((m): [number, string] => [m.memberId, m.memberName])
		])
	);

	/**
	 * Format the participant list concisely for frozen snapshot entries.
	 */
	function formatParticipantsSummary(entry: SnapshotEntry): string {
		return entry.participants.map((p) => p.memberName).join(', ');
	}

	/**
	 * Copy the plain-text rateio summary to the system clipboard.
	 */
	async function copySummary(): Promise<void> {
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
			<h1>Auditoria — {formatYearMonth(data.snapshot.referenceMonth)}</h1>
			<span class="badge">Fechado</span>
		</div>
		<p class="muted">
			Fechado em {isoToBrDate(data.snapshot.closedDate)}
			{#if data.snapshot.notes}
				— {data.snapshot.notes}
			{/if}
		</p>
	</div>

	<div class="head-controls">
		<button class="btn btn--filled" type="button" onclick={copySummary}>
			{copied ? 'Resumo copiado!' : 'Copiar resumo'}
		</button>
	</div>
</section>

{#if form?.error}
	<p class="alert alert--error">{form.error}</p>
{/if}
{#if copyFailed}
	<p class="alert alert--error">
		Não foi possível copiar automaticamente. Verifique as permissões da área de transferência.
	</p>
{/if}

<div class="stack">
	<section class="kpi-grid">
		<article class="card kpi">
			<span class="kpi__label">Total Compartilhado</span>
			<strong class="kpi__value">
				<Money value={data.snapshot.evaluation.totalSharedGross} />
			</strong>
			<span class="kpi__sub muted">Contas da casa, cartão e despesas diretas</span>
		</article>
		<article class="card kpi">
			<span class="kpi__label">Reembolsos / Créditos</span>
			<strong class="kpi__value positive">
				<Money value={data.snapshot.evaluation.totalInflows} />
			</strong>
			<span class="kpi__sub muted">Abatidos das obrigações compartilhadas</span>
		</article>
		<article class="card kpi">
			<span class="kpi__label">Total Pessoal</span>
			<strong class="kpi__value"><Money value={data.snapshot.evaluation.totalPersonal} /></strong>
			<span class="kpi__sub muted">Fora do teto protetivo de renda</span>
		</article>
		<article class="card kpi">
			<span class="kpi__label">Lançamentos</span>
			<strong class="kpi__value num">{data.snapshot.entries.length}</strong>
			<span class="kpi__sub muted">Registro congelado no fechamento</span>
		</article>
	</section>

	<RateioSummarySection evaluation={data.snapshot.evaluation} {memberNameById} />

	<section class="card">
		<h2 class="section-title">Rendas e Tetos Congelados</h2>
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Participante</th>
						<th>Ativo no ciclo</th>
						<th class="num-right">Renda no mês</th>
						<th class="num-right">Teto (%)</th>
					</tr>
				</thead>
				<tbody>
					{#each data.snapshot.cycleMembers as member (member.memberId)}
						<tr>
							<td><strong>{member.memberName}</strong></td>
							<td>
								<span class="badge" class:badge--positive={member.participates}>
									{member.participates ? 'Participa' : 'Fora do teto'}
								</span>
							</td>
							<td class="num num-right">
								{#if member.income !== null}
									<Money value={member.income} />
								{:else}
									<span class="muted">Sem renda</span>
								{/if}
							</td>
							<td class="num num-right">
								{#if member.incomeCapPercent !== null}
									{member.incomeCapPercent
										.times(HUNDRED)
										.toDecimalPlaces(2)
										.toFixed()
										.replace('.', ',')}%
								{:else}
									<span class="muted">Sem teto</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="card">
		<h2 class="section-title">Lançamentos Congelados ({data.snapshot.entries.length})</h2>
		{#if data.snapshot.entries.length === 0}
			<p class="muted empty">Nenhum lançamento registrado neste fechamento.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Data</th>
							<th>Descrição / Participantes</th>
							<th>Tipo</th>
							<th>Meio / Pagador</th>
							<th class="num-right">Valor</th>
						</tr>
					</thead>
					<tbody>
						{#each data.snapshot.entries as entry (entry.id)}
							<tr>
								<td class="num muted">{isoToBrDate(entry.date)}</td>
								<td>
									<strong>{entry.description}</strong>
									{#if entry.installmentNumber && entry.installmentTotal}
										<span class="badge">
											{entry.installmentNumber}/{entry.installmentTotal}
										</span>
									{/if}
									<div class="sub muted">{formatParticipantsSummary(entry)}</div>
									{#if entry.notes}
										<div class="sub muted">{entry.notes}</div>
									{/if}
								</td>
								<td>
									<div class="badges">
										<span
											class="badge"
											class:badge--positive={entry.kind === 'CASH_INFLOW'}
											class:badge--accent={entry.kind !== 'CASH_INFLOW'}
										>
											{BILL_ENTRY_KIND_LABELS[entry.kind]}
										</span>
										{#if entry.kind !== 'CASH_INFLOW'}
											<span class="badge">{BILL_SPLIT_SCOPE_LABELS[entry.splitScope]}</span>
										{/if}
									</div>
								</td>
								<td>
									<div>{entry.paymentMethodName ?? 'Sem meio'}</div>
									<div class="sub muted">
										{#if entry.kind === 'CASH_INFLOW'}
											Recebido por: {entry.paidByMemberName}
										{:else if entry.kind === 'DIRECT_EXPENSE'}
											Abate para: {entry.paidByMemberName}
										{:else if entry.paymentMethodName}
											Titular: {entry.paidByMemberName}
										{:else}
											Responsável: {entry.paidByMemberName}
										{/if}
									</div>
								</td>
								<td class="num num-right" class:positive={entry.kind === 'CASH_INFLOW'}>
									<strong>
										<Money value={entry.amount} prefix={entry.kind === 'CASH_INFLOW' ? '+' : ''} />
									</strong>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	<section class="danger-row">
		<form
			bind:this={deleteFormEl}
			method="POST"
			action="?/deleteCycle"
			use:enhance={() =>
				async ({ update }) => {
					deleteConfirmOpen = false;
					await update();
				}}
		>
			<button
				class="btn btn--text btn--danger"
				type="button"
				onclick={() => {
					deleteConfirmOpen = true;
				}}
			>
				Excluir fechamento permanentemente
			</button>
		</form>
	</section>
</div>

<ConfirmDialog
	open={deleteConfirmOpen}
	title="Excluir fechamento"
	confirmLabel="Excluir fechamento"
	danger={true}
	onCancel={() => {
		deleteConfirmOpen = false;
	}}
	onConfirm={() => {
		deleteFormEl?.requestSubmit();
	}}
>
	Excluir permanentemente o fechamento de
	<strong>{formatYearMonth(data.snapshot.referenceMonth)}</strong>, sua auditoria congelada e os
	<strong>{data.snapshot.entries.length}</strong> lançamento(s) desse mês? Esta ação não pode ser desfeita.
</ConfirmDialog>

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
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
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

	.danger-row {
		display: flex;
		justify-content: flex-end;
	}
</style>
