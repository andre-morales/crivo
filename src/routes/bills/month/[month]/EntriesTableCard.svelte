<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		BILL_ENTRY_KIND_LABELS,
		BILL_ENTRY_KIND_OPTIONS,
		BILL_ENTRY_STATUS_LABELS,
		BILL_SPLIT_SCOPE_LABELS,
		DIRECT_PAYMENT_LABEL
	} from '#lib/bills/labels';
	import type { YearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import SortableTh from '#lib/components/ui/SortableTh.svelte';
	import { ZERO } from '#lib/finance/decimal';
	import type { BillEntryRow } from '#lib/server/bills/cycles';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';
	import { type IsoDate, isoToBrDate } from '#lib/utils/date';
	import { createTableSort } from '#lib/utils/table-sort.svelte';
	import EntryForm from './EntryForm.svelte';

	interface Props {
		entries: BillEntryRow[];
		referenceMonth: YearMonth;
		todayIso: IsoDate;
		activeMembers: BillMemberRow[];
		allMembers: BillMemberRow[];
		paymentMethods: PaymentMethodRow[];
		isClosed: boolean;
		editError?: string | null;
	}

	const {
		entries,
		referenceMonth,
		todayIso,
		activeMembers,
		allMembers,
		paymentMethods,
		isClosed,
		editError = null
	}: Props = $props();

	let searchQuery = $state('');
	let kindFilter = $state('');
	let methodFilter = $state('');
	let payerFilter = $state('');
	let editingEntryId = $state<number | null>(null);

	const filteredEntries = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return entries.filter((entry) => {
			if (q) {
				const haystack = `${entry.description} ${entry.notes ?? ''}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			if (kindFilter && entry.kind !== kindFilter) {
				return false;
			}
			if (methodFilter === 'NONE' && entry.paymentMethodId !== null) {
				return false;
			}
			if (
				methodFilter &&
				methodFilter !== 'NONE' &&
				String(entry.paymentMethodId) !== methodFilter
			) {
				return false;
			}
			if (payerFilter && String(entry.paidByMemberId) !== payerFilter) {
				return false;
			}
			return true;
		});
	});

	const entrySort = createTableSort(
		() => filteredEntries,
		{
			date: { kind: 'date', value: (r) => r.date },
			description: { kind: 'text', value: (r) => r.description },
			kind: { kind: 'text', value: (r) => BILL_ENTRY_KIND_LABELS[r.kind] },
			amount: { kind: 'decimal', value: (r) => r.amount }
		},
		{ key: 'date', dir: 'desc' }
	);

	/**
	 * Format the participant list concisely for display in the ledger table.
	 */
	function formatParticipantsSummary(entry: BillEntryRow): string {
		if (
			activeMembers.length > 0 &&
			entry.participants.length === activeMembers.length &&
			activeMembers.every((m) => entry.participants.some((p) => p.memberId === m.id))
		) {
			return `Todos (${entry.participants.length})`;
		}
		return entry.participants.map((p) => p.memberName).join(', ');
	}

	/**
	 * Merge active members with any historical member referenced by an entry being edited.
	 */
	function membersForEntry(entry: BillEntryRow): BillMemberRow[] {
		const activeIds = new Set(activeMembers.map((m) => m.id));
		const extras = allMembers.filter(
			(m) =>
				!activeIds.has(m.id) &&
				(m.id === entry.paidByMemberId || entry.participants.some((p) => p.memberId === m.id))
		);
		return [...activeMembers, ...extras];
	}

	/**
	 * Return active payment methods plus any inactive method still referenced by the edited entry.
	 */
	function methodsForEntry(entry: BillEntryRow): PaymentMethodRow[] {
		return paymentMethods.filter((m) => m.active || m.id === entry.paymentMethodId);
	}
</script>

<section class="card">
	<div class="section-head">
		<h2>Lançamentos do Ciclo ({filteredEntries.length})</h2>
		{#if !isClosed}
			<div class="section-head__actions">
				<form method="POST" action="?/syncRecurring" use:enhance>
					<input type="hidden" name="referenceMonth" value={referenceMonth} />
					<button class="btn btn--filled btn--sm" type="submit">Sincronizar contas fixas</button>
				</form>
				<form method="POST" action="?/syncInstallments" use:enhance>
					<input type="hidden" name="referenceMonth" value={referenceMonth} />
					<button class="btn btn--filled btn--sm" type="submit">Sincronizar parcelas</button>
				</form>
			</div>
		{/if}
	</div>

	<div class="filter-bar">
		<input
			class="input"
			type="search"
			placeholder="Buscar por descrição ou observação..."
			bind:value={searchQuery}
		/>
		<select class="input" bind:value={kindFilter}>
			<option value="">Todos os tipos</option>
			{#each BILL_ENTRY_KIND_OPTIONS as option (option.value)}
				<option value={option.value}>{option.label}</option>
			{/each}
		</select>
		<select class="input" bind:value={methodFilter}>
			<option value="">Todos os meios</option>
			<option value="NONE">{DIRECT_PAYMENT_LABEL}</option>
			{#each paymentMethods as method (method.id)}
				<option value={String(method.id)}>{method.name}</option>
			{/each}
		</select>
		<select class="input" bind:value={payerFilter}>
			<option value="">Todos os pagadores</option>
			{#each allMembers as member (member.id)}
				<option value={String(member.id)}>{member.name}</option>
			{/each}
		</select>
	</div>

	{#if entries.length === 0}
		<p class="muted empty">
			Nenhum lançamento neste ciclo ainda. Use "+ Novo lançamento" para começar.
		</p>
	{:else if filteredEntries.length === 0}
		<p class="muted empty">Nenhum lançamento corresponde aos filtros aplicados.</p>
	{:else}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<SortableTh sort={entrySort} column="date">Data</SortableTh>
						<SortableTh sort={entrySort} column="description">Descrição / Participantes</SortableTh>
						<SortableTh sort={entrySort} column="kind">Tipo</SortableTh>
						<th>Meio / Pagador</th>
						<SortableTh sort={entrySort} column="amount" align="right">Valor</SortableTh>
						{#if !isClosed}
							<th class="col-actions"></th>
						{/if}
					</tr>
				</thead>
				<tbody>
					{#each entrySort.rows as entry (entry.id)}
						<tr>
							<td class="num muted">{isoToBrDate(entry.date)}</td>
							<td>
								<strong>{entry.description}</strong>
								{#if entry.status === 'PENDING'}
									<span class="badge badge--warning">{BILL_ENTRY_STATUS_LABELS[entry.status]}</span>
								{/if}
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
								<div>
									{#if entry.kind === 'CASH_INFLOW'}
										Reembolso
									{:else}
										{entry.paymentMethodName ?? DIRECT_PAYMENT_LABEL}
									{/if}
								</div>
								<div class="sub muted">
									{#if entry.kind === 'CASH_INFLOW'}
										Recebido por: {entry.paidByMemberName}
									{:else if entry.paymentMethodId === null || entry.paymentMethodKind === 'DEBIT'}
										Abate para: {entry.paidByMemberName}
									{:else}
										Titular: {entry.paidByMemberName}
									{/if}
								</div>
							</td>
							<td class="num num-right" class:positive={entry.kind === 'CASH_INFLOW'}>
								{#if entry.status === 'PENDING' && !isClosed}
									<form method="POST" action="?/confirmEntry" use:enhance class="confirm-inline">
										<input type="hidden" name="id" value={entry.id} />
										<input
											class="input num confirm-inline__input input--sm"
											name="amount"
											type="text"
											inputmode="decimal"
											placeholder="Valor"
											value={entry.amount.gt(ZERO) ? entry.amount.toFixed(2).replace('.', ',') : ''}
											required
										/>
										<button class="btn btn--filled btn--sm" type="submit">Confirmar</button>
									</form>
								{:else}
									<strong>
										<Money value={entry.amount} prefix={entry.kind === 'CASH_INFLOW' ? '+' : ''} />
									</strong>
								{/if}
							</td>
							{#if !isClosed}
								<td>
									<div class="row-actions">
										<button
											type="button"
											class="btn btn--text btn--sm"
											onclick={() =>
												(editingEntryId = editingEntryId === entry.id ? null : entry.id)}
										>
											{editingEntryId === entry.id ? 'Cancelar' : 'Editar'}
										</button>
										<form method="POST" action="?/deleteEntry" use:enhance>
											<input type="hidden" name="id" value={entry.id} />
											<button class="btn btn--text btn--danger btn--sm" type="submit">
												Remover
											</button>
										</form>
									</div>
								</td>
							{/if}
						</tr>
						{#if editingEntryId === entry.id && !isClosed}
							<tr class="edit-row">
								<td colspan="6">
									<EntryForm
										{referenceMonth}
										{todayIso}
										members={membersForEntry(entry)}
										paymentMethods={methodsForEntry(entry)}
										action="?/updateEntry"
										submitLabel="Salvar alterações"
										initialEntry={entry}
										error={editError}
										onSaved={() => (editingEntryId = null)}
									/>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style lang="scss">
	@use 'tokens' as *;

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.section-head h2 {
		margin: 0;
		font-size: 1.1rem;
	}

	.section-head__actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.confirm-inline {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		justify-content: flex-end;
	}

	.confirm-inline__input {
		width: 96px;
		text-align: right;
	}

	.filter-bar {
		display: grid;
		grid-template-columns: minmax(180px, 1.5fr) repeat(3, minmax(150px, 1fr));
		gap: 0.65rem;
		margin-bottom: 1rem;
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

	.row-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
	}

	.edit-row {
		background: $surface-muted;
	}

	.empty {
		margin: 0.5rem 0 0;
		font-size: 0.92rem;
	}

	@media (max-width: 768px) {
		.filter-bar {
			grid-template-columns: 1fr;
		}
	}
</style>
