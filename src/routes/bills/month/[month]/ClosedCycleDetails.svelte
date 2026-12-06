<script lang="ts">
	import {
		BILL_ENTRY_KIND_LABELS,
		BILL_SPLIT_SCOPE_LABELS,
		DIRECT_PAYMENT_LABEL
	} from '#lib/bills/labels';
	import type { ClosedCycleSnapshot, SnapshotEntry } from '#lib/bills/snapshot';
	import Money from '#lib/components/format/Money.svelte';
	import { HUNDRED } from '#lib/finance/decimal';
	import { isoToBrDate } from '#lib/utils/date';

	interface Props {
		snapshot: ClosedCycleSnapshot;
	}

	const { snapshot }: Props = $props();

	/**
	 * Format the participant list concisely for frozen snapshot entries.
	 */
	function formatParticipantsSummary(entry: SnapshotEntry): string {
		return entry.participants.map((p) => p.memberName).join(', ');
	}
</script>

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
				{#each snapshot.cycleMembers as member (member.memberId)}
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
	<h2 class="section-title">Lançamentos Congelados ({snapshot.entries.length})</h2>
	{#if snapshot.entries.length === 0}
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
					{#each snapshot.entries as entry (entry.id)}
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

<style>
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
</style>
