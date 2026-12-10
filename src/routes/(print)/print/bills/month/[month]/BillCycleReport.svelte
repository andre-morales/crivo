<svelte:options css="injected" />

<script lang="ts">
	import {
		BILL_ENTRY_KIND_LABELS,
		BILL_SPLIT_SCOPE_LABELS,
		DIRECT_PAYMENT_LABEL,
		PAYMENT_METHOD_KIND_LABELS
	} from '#lib/bills/labels';
	import type { RateioEvaluationResult } from '#lib/bills/types';
	import { formatYearMonth, type YearMonth } from '#lib/bills/year-month';
	import type { BillEntryRow, CycleMemberRow } from '#lib/server/bills/cycles';
	import { type IsoDate, isoToBrDate } from '#lib/utils/date';
	import { formatBRL, HUNDRED, ZERO } from '#lib/utils/decimal';

	interface Props {
		reportVersion: number;
		referenceMonth: YearMonth;
		closedDate: IsoDate | null;
		generatedAt: string;
		notes: string | null;
		cycleMembers: CycleMemberRow[];
		entries: BillEntryRow[];
		evaluation: RateioEvaluationResult;
	}

	const {
		reportVersion,
		referenceMonth,
		closedDate,
		generatedAt,
		notes,
		cycleMembers,
		entries,
		evaluation
	}: Props = $props();

	const memberNameById = $derived(
		new Map([
			...cycleMembers.map((member): [number, string] => [member.memberId, member.memberName]),
			...evaluation.members.map((member): [number, string] => [member.memberId, member.memberName])
		])
	);

	function formatCapPercent(entry: CycleMemberRow): string {
		if (entry.incomeCapPercent === null) return 'Sem teto';
		return `${entry.incomeCapPercent.times(HUNDRED).toDecimalPlaces(2).toFixed().replace('.', ',')}%`;
	}

	function formatParticipants(entry: BillEntryRow): string {
		return entry.participants.map((participant) => participant.memberName).join(', ');
	}

	function formatGeneratedTimestamp(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return new Intl.DateTimeFormat('pt-BR', {
			dateStyle: 'short',
			timeStyle: 'short'
		}).format(date);
	}
</script>

<main class="report">
	<header>
		<div>
			<h1>Rateio — {formatYearMonth(referenceMonth)}</h1>
			<p class="subtitle">
				{#if closedDate}
					Fechado em {isoToBrDate(closedDate)}
				{:else}
					Prévia gerada em {formatGeneratedTimestamp(generatedAt)}
				{/if}
				{#if notes}
					— {notes}
				{/if}
			</p>
		</div>
	</header>

	{#if evaluation.pendingEntryCount > 0}
		<aside class="callout">
			Há <strong>{evaluation.pendingEntryCount}</strong> lançamento(s) pendente(s) que não entram no cálculo.
		</aside>
	{/if}

	{#if evaluation.allMembersCapped}
		<aside class="callout">
			<strong>Todos os participantes atingiram o teto de renda.</strong>
			Sobrou um excedente de <strong>{formatBRL(evaluation.unabsorbedExcess)}</strong> sem membro desbloqueado
			para absorção.
		</aside>
	{/if}

	<section class="kpi-grid">
		<article>
			<span class="label">Total Compartilhado</span>
			<strong class="value num">{formatBRL(evaluation.totalSharedGross)}</strong>
		</article>
		<article>
			<span class="label">Reembolsos / Créditos</span>
			<strong class="value num positive">{formatBRL(evaluation.totalInflows)}</strong>
		</article>
		<article>
			<span class="label">Total Pessoal</span>
			<strong class="value num">{formatBRL(evaluation.totalPersonal)}</strong>
		</article>
		<article>
			<span class="label">Lançamentos</span>
			<strong class="value num">{entries.length}</strong>
		</article>
	</section>

	<section>
		<h2>Acerto Final</h2>
		<div class="two-column-grid">
			<article class="card avoid-break">
				<h3>Simplificado</h3>
				<p class="card-note">
					Transferências mínimas entre participantes já descontando os meios de Crédito.
				</p>
				{#if evaluation.payments.length === 0}
					<p class="muted empty">Tudo quitado. Nenhum pagamento necessário.</p>
				{:else}
					<ul class="settlement-list">
						{#each evaluation.payments as payment (`s-${payment.fromMemberId}-${payment.targetKind}-${payment.targetLabel}`)}
							<li>
								<span class="route">
									<strong>
										{memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`}
									</strong>
									<span class="muted">→</span>
									<strong>{payment.targetLabel}</strong>
								</span>
								<strong class="num">{formatBRL(payment.amount)}</strong>
							</li>
						{/each}
					</ul>
				{/if}
			</article>

			<article class="card avoid-break">
				<h3>Por Destino</h3>
				<p class="card-note">
					Fatia exata de cada participante por meio de Crédito e ajustes entre membros.
				</p>
				{#if evaluation.detailedPayments.length === 0}
					<p class="muted empty">Tudo quitado. Nenhum pagamento necessário.</p>
				{:else}
					<ul class="settlement-list">
						{#each evaluation.detailedPayments as payment (`d-${payment.fromMemberId}-${payment.targetKind}-${payment.targetLabel}`)}
							<li>
								<span class="route">
									<strong>
										{memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`}
									</strong>
									<span class="muted">→</span>
									<strong>{payment.targetLabel}</strong>
									{#if payment.targetKind === 'MEMBER_REIMBURSEMENT'}
										<span class="badge badge--pos">Ajuste</span>
									{/if}
								</span>
								<strong class="num">{formatBRL(payment.amount)}</strong>
							</li>
						{/each}
					</ul>
				{/if}
			</article>
		</div>
	</section>

	<section>
		<h2>Resumo por Meio de Pagamento</h2>
		{#if evaluation.paymentMethods.length === 0}
			<p class="muted empty">Nenhum lançamento vinculado a meios de pagamento neste ciclo.</p>
		{:else}
			<div class="two-column-grid">
				{#each evaluation.paymentMethods as method (method.paymentMethodId)}
					<article class="card method-card avoid-break">
						<div class="card-head">
							<div class="badges">
								<h3>{method.paymentMethodName}</h3>
								<span class="badge">{PAYMENT_METHOD_KIND_LABELS[method.kind]}</span>
							</div>
							<strong class="num">{formatBRL(method.totalAmount)}</strong>
						</div>
						<p class="muted owner">
							Titular: {memberNameById.get(method.ownerMemberId) ?? `#${method.ownerMemberId}`}
						</p>
						<div class="badges">
							{#each method.memberShares as share (share.memberId)}
								<span class="badge">
									{share.memberName}: <span class="num">{formatBRL(share.amount)}</span>
								</span>
							{/each}
						</div>
					</article>
				{/each}
			</div>
		{/if}
	</section>

	<section>
		<h2>Resumo por Membro</h2>
		<div class="two-column-grid">
			{#each evaluation.members as member (member.memberId)}
				<article class="card member-card avoid-break">
					<div class="card-head">
						<h3>{member.memberName}</h3>
						<div class="badges">
							{#if member.wasCapped}
								<span class="badge badge--warn">Teto aplicado</span>
							{/if}
							{#if member.netBalance.gt(ZERO)}
								<span class="badge badge--neg">A pagar</span>
							{:else if member.netBalance.isNegative()}
								<span class="badge badge--pos">A receber</span>
							{:else}
								<span class="badge">Quitado</span>
							{/if}
						</div>
					</div>

					<dl class="breakdown">
						{#if member.sharedGross.gt(ZERO)}
							<div class="row">
								<dt>Despesas compartilhadas</dt>
								<dd class="num">{formatBRL(member.sharedGross)}</dd>
							</div>
							{#each member.sharedByMethod as methodSummary (methodSummary.paymentMethodName)}
								<div class="row sub">
									<dt>{methodSummary.paymentMethodName}</dt>
									<dd class="num">{formatBRL(methodSummary.amount)}</dd>
								</div>
							{/each}
						{/if}
						{#if member.inflowCredit.gt(ZERO)}
							<div class="row">
								<dt>Crédito de reembolsos</dt>
								<dd class="num positive">-{formatBRL(member.inflowCredit)}</dd>
							</div>
						{/if}
						{#if member.capRelief.gt(ZERO)}
							<div class="row">
								<dt>Alívio de teto</dt>
								<dd class="num positive">-{formatBRL(member.capRelief)}</dd>
							</div>
						{/if}
						{#if member.capSurcharge.gt(ZERO)}
							<div class="row">
								<dt>Redistribuição de teto</dt>
								<dd class="num negative">+{formatBRL(member.capSurcharge)}</dd>
							</div>
						{/if}
						{#if member.personalTotal.gt(ZERO)}
							<div class="row">
								<dt>Despesas pessoais</dt>
								<dd class="num">{formatBRL(member.personalTotal)}</dd>
							</div>
						{/if}

						<div class="row total">
							<dt>Total responsabilidade</dt>
							<dd class="num"><strong>{formatBRL(member.totalResponsibility)}</strong></dd>
						</div>

						{#if member.totalAbates.gt(ZERO)}
							<div class="row">
								<dt>Abates</dt>
								<dd class="num positive">-{formatBRL(member.totalAbates)}</dd>
							</div>
							{#each member.abatesByMethod as methodSummary (methodSummary.paymentMethodName)}
								<div class="row sub">
									<dt>{methodSummary.paymentMethodName}</dt>
									<dd class="num">{formatBRL(methodSummary.amount)}</dd>
								</div>
							{/each}
						{/if}

						{#if member.cashInflowsReceived.gt(ZERO)}
							<div class="row">
								<dt>Reembolsos em caixa</dt>
								<dd class="num">+{formatBRL(member.cashInflowsReceived)}</dd>
							</div>
						{/if}

						<div class="row final">
							<dt>
								{#if member.netBalance.gt(ZERO)}
									Saldo a pagar
								{:else if member.netBalance.isNegative()}
									Saldo a receber
								{:else}
									Saldo final
								{/if}
							</dt>
							<dd
								class="num"
								class:negative={member.netBalance.gt(ZERO)}
								class:positive={member.netBalance.isNegative()}
							>
								<strong>{formatBRL(member.netBalance.abs())}</strong>
							</dd>
						</div>
					</dl>
				</article>
			{/each}
		</div>
	</section>

	<section>
		<h2>Lançamentos ({entries.length})</h2>
		{#if entries.length === 0}
			<p class="muted empty">Nenhum lançamento registrado neste ciclo.</p>
		{:else}
			<table>
				<thead>
					<tr>
						<th>Data</th>
						<th>Descrição E Participantes</th>
						<th>Tipo</th>
						<th>Meio Pagador</th>
						<th class="num-right">Valor</th>
					</tr>
				</thead>
				<tbody>
					{#each entries as entry (entry.id)}
						<tr>
							<td class="num muted nowrap">{isoToBrDate(entry.date)}</td>
							<td>
								<strong>{entry.description}</strong>
								{#if entry.installmentNumber && entry.installmentTotal}
									<span class="badge">{entry.installmentNumber}/{entry.installmentTotal}</span>
								{/if}
								{#if entry.status === 'PENDING'}
									<span class="badge badge--warn">Pendente</span>
								{/if}
								<div class="sub">{formatParticipants(entry)}</div>
								{#if entry.notes}
									<div class="sub">{entry.notes}</div>
								{/if}
							</td>
							<td>
								{BILL_ENTRY_KIND_LABELS[entry.kind]}
								{#if entry.kind !== 'CASH_INFLOW'}
									| {BILL_SPLIT_SCOPE_LABELS[entry.splitScope]}
								{/if}
							</td>
							<td>
								<div>
									{#if entry.kind === 'CASH_INFLOW'}
										Reembolso
									{:else}
										{entry.paymentMethodName ?? DIRECT_PAYMENT_LABEL}
									{/if}
								</div>
								<div class="sub">
									{#if entry.kind === 'CASH_INFLOW'}
										Recebido por: {entry.paidByMemberName}
									{:else if entry.paymentMethodId === null || entry.paymentMethodKind === 'DEBIT'}
										Abate para: {entry.paidByMemberName}
									{:else}
										Titular: {entry.paidByMemberName}
									{/if}
								</div>
							</td>
							<td class="num num-right nowrap" class:positive={entry.kind === 'CASH_INFLOW'}>
								<strong>
									{entry.kind === 'CASH_INFLOW' ? '+' : ''}{formatBRL(entry.amount)}
								</strong>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>

	<section class="avoid-break">
		<h2>Rendas e Tetos do Ciclo</h2>
		<table>
			<thead>
				<tr>
					<th>Participante</th>
					<th>Ativo no ciclo</th>
					<th class="num-right">Renda no mês</th>
					<th class="num-right">Teto (%)</th>
				</tr>
			</thead>
			<tbody>
				{#each cycleMembers as member (member.memberId)}
					<tr>
						<td><strong>{member.memberName}</strong></td>
						<td>
							{member.participates ? 'Participa' : 'Fora do teto'}
						</td>
						<td class="num num-right">
							{#if member.income !== null}
								{formatBRL(member.income)}
							{:else}
								<span class="muted">Sem renda</span>
							{/if}
						</td>
						<td class="num num-right">
							{#if member.incomeCapPercent !== null}
								{formatCapPercent(member)}
							{:else}
								<span class="muted">Sem teto</span>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>

	<footer>
		<span>Crivo — Relatório de Fechamento v{reportVersion}</span>
		<span>
			Competência {formatYearMonth(referenceMonth)} • Gerado em
			{formatGeneratedTimestamp(generatedAt)}
		</span>
	</footer>
</main>

<style lang="scss">
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		padding: 0;
		background: #ffffff;
		color: #111827;
		font-family: Arial, Helvetica, system-ui, sans-serif;
		font-size: 10pt;
		line-height: 1.35;
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}

	main {
		max-width: 980px;
		margin: 0 auto;
		padding: 24px 28px 36px;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding-bottom: 12px;
		border-bottom: 2px solid #111827;
	}

	h1 {
		margin: 4px 0;
		font-size: 18pt;
	}

	h2 {
		margin: 8px 0;
		font-size: 12pt;
		text-transform: uppercase;
		color: #374151;
		break-after: avoid;
		page-break-after: avoid;
	}

	h3 {
		margin: 0 0 4px;
		font-size: 10pt;
	}

	.subtitle {
		margin: 4px 0 0;
		color: #4b5563;
	}

	.callout {
		margin: 0;
		padding: 8px 12px;
		border-radius: 6px;
		background: #fffbeb;
		border: 1px solid #f59e0b;
		color: #92400e;
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 10px;

		article {
			border: 1px solid #d1d5db;
			border-radius: 6px;
			padding: 10px 12px;
			background: #f9fafb;
			display: flex;
			flex-direction: column;
			gap: 2px;
		}

		.label {
			color: #4b5563;
		}

		.value {
			font-size: 14pt;
		}
	}

	section {
		display: flex;
		flex-direction: column;
	}

	.two-column-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.card {
		border: 1px solid #d1d5db;
		border-radius: 6px;
		padding: 10px 12px;
		background: #ffffff;
	}

	.member-card {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.card-note {
		margin: 0 0 1rem 0;
		font-size: 8pt;
		color: #6b7280;
	}

	.breakdown {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;

		.row {
			display: flex;
			align-items: baseline;
			justify-content: space-between;
			gap: 8px;

			dt,
			dd {
				margin: 0;
			}

			&.sub {
				padding-left: 10px;
			}

			&.total,
			&.final {
				padding-top: 5px;
				margin-top: 3px;
				border-top: 1px solid #e5e7eb;
				font-weight: bold;
			}
		}
	}

	ul.settlement-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;

		li {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 8px;
			padding: 6px 8px;
			border: 1px solid #e5e7eb;
			border-radius: 4px;
			background: #f9fafb;
		}
	}

	.route {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}

	.owner {
		margin: 0 0 1rem 0;
	}

	table {
		width: 100%;
		border-collapse: collapse;

		thead {
			display: table-header-group;
		}

		th,
		td {
			text-align: left;
			padding: 6px 8px;
			border-bottom: 1px solid #e5e7eb;
			vertical-align: top;
		}

		th {
			background: #f3f4f6;
			border-top: 1px solid #d1d5db;
			border-bottom: 1px solid #d1d5db;
			text-transform: uppercase;
			letter-spacing: 0.02em;
			color: #374151;
		}

		tbody tr {
			break-inside: avoid;
			page-break-inside: avoid;
		}
	}

	.badges {
		display: inline-flex;
		align-items: baseline;
		flex-wrap: nowrap;
		gap: 4px;
	}

	.badge {
		display: inline-block;
		padding: 1px 6px;
		border-radius: 4px;
		font-size: 9pt;
		font-weight: 600;
		background: #f3f4f6;
		border: 1px solid #d1d5db;
		color: #374151;
	}

	.badge--pos {
		background: #ecfdf5;
		border-color: #a7f3d0;
		color: #065f46;
	}

	.badge--neg {
		background: #fef2f2;
		border-color: #fecaca;
		color: #991b1b;
	}

	.badge--warn {
		background: #fffbeb;
		border-color: #fde68a;
		color: #92400e;
	}

	.num {
		font-family: monospace;
	}

	.num-right {
		text-align: right;
	}

	.nowrap {
		white-space: nowrap;
	}

	.muted {
		color: #6b7280;
	}

	.sub {
		font-size: 9pt;
		margin-top: 2px;
		color: #6b7280;
	}

	.positive {
		color: #065f46;
	}

	.negative {
		color: #991b1b;
	}

	.empty {
		margin: 0;
		font-size: 9pt;
	}

	footer {
		margin-top: 8px;
		padding-top: 10px;
		border-top: 1px solid #d1d5db;
		display: flex;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		font-size: 9pt;
		color: #6b7280;
	}

	.avoid-break {
		break-inside: avoid;
		page-break-inside: avoid;
	}

	@page {
		size: A4;
		margin: 12mm;
	}

	@media print {
		.report {
			max-width: none;
			padding: 0;
			gap: 14px;
		}
	}

	@media screen and (max-width: 720px) {
		.report {
			padding: 16px;
		}

		.kpi-grid,
		.two-column-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
