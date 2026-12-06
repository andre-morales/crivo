<script lang="ts">
	import { PAYMENT_METHOD_KIND_LABELS } from '#lib/bills/labels';
	import type { RateioEvaluationResult } from '#lib/bills/types';
	import Money from '#lib/components/format/Money.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { ZERO } from '#lib/finance/decimal';

	interface Props {
		evaluation: RateioEvaluationResult;
		memberNameById: Map<number, string>;
	}

	const { evaluation, memberNameById }: Props = $props();

	let settlementView = $state<'SIMPLIFIED' | 'DETAILED'>('SIMPLIFIED');
	const displayedPayments = $derived(
		settlementView === 'SIMPLIFIED' ? evaluation.payments : evaluation.detailedPayments
	);
</script>

{#if evaluation.pendingEntryCount > 0}
	<Callout variant="warning">
		Há <strong>{evaluation.pendingEntryCount}</strong> lançamento(s) pendente(s) que ainda não entram
		no cálculo.
	</Callout>
{/if}

{#if evaluation.allMembersCapped}
	<Callout variant="warning">
		<strong>Todos os participantes atingiram o teto de renda.</strong>
		Sobrou um excedente de <Money value={evaluation.unabsorbedExcess} /> sem membro desbloqueado para
		absorção.
	</Callout>
{/if}

<section class="summary-section">
	<h2>Resumo por Membro</h2>
	<div class="member-grid">
		{#each evaluation.members as member (member.memberId)}
			<article class="card member-card">
				<div class="member-card__head">
					<strong>{member.memberName}</strong>
					<div class="member-card__badges">
						{#if member.wasCapped}
							<span class="badge badge--warning">Teto aplicado</span>
						{/if}
						{#if member.netBalance.gt(ZERO)}
							<span class="badge badge--negative">A pagar</span>
						{:else if member.netBalance.isNegative()}
							<span class="badge badge--positive">A receber</span>
						{:else}
							<span class="badge">Quitado</span>
						{/if}
					</div>
				</div>

				<dl class="breakdown">
					{#if member.householdBillsShare.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Contas da casa</dt>
							<dd class="num"><Money value={member.householdBillsShare} /></dd>
						</div>
					{/if}
					{#if member.cardSharedShare.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Cartão (compartilhado)</dt>
							<dd class="num"><Money value={member.cardSharedShare} /></dd>
						</div>
					{/if}
					{#if member.directSharedShare.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Direto / VR / VA</dt>
							<dd class="num"><Money value={member.directSharedShare} /></dd>
						</div>
					{/if}
					{#if member.inflowCredit.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Crédito de reembolsos</dt>
							<dd class="num positive">-<Money value={member.inflowCredit} /></dd>
						</div>
					{/if}
					{#if member.capRelief.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Alívio de teto</dt>
							<dd class="num positive">-<Money value={member.capRelief} /></dd>
						</div>
					{/if}
					{#if member.capSurcharge.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Redistribuição de teto</dt>
							<dd class="num negative">+<Money value={member.capSurcharge} /></dd>
						</div>
					{/if}
					{#if member.personalTotal.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Despesas pessoais</dt>
							<dd class="num"><Money value={member.personalTotal} /></dd>
						</div>
					{/if}

					<div class="breakdown__row breakdown__row--total">
						<dt>Total responsabilidade</dt>
						<dd class="num"><strong><Money value={member.totalResponsibility} /></strong></dd>
					</div>

					{#if member.totalAbates.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Abates (VR / Direto)</dt>
							<dd class="num positive">-<Money value={member.totalAbates} /></dd>
						</div>
						{#each member.abatesByMethod as methodSummary (methodSummary.paymentMethodName)}
							<div class="breakdown__row breakdown__row--sub muted">
								<dt>{methodSummary.paymentMethodName}</dt>
								<dd class="num"><Money value={methodSummary.amount} /></dd>
							</div>
						{/each}
					{/if}

					{#if member.cashInflowsReceived.gt(ZERO)}
						<div class="breakdown__row">
							<dt>Reembolsos em caixa</dt>
							<dd class="num">+<Money value={member.cashInflowsReceived} /></dd>
						</div>
					{/if}

					<div class="breakdown__row breakdown__row--final">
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
							<strong><Money value={member.netBalance.abs()} /></strong>
						</dd>
					</div>
				</dl>
			</article>
		{/each}
	</div>
</section>

<section class="two-col">
	<article class="card">
		<div class="settlement-head">
			<h2>
				Acerto Final
				<HelpTooltip>
					<strong>Simplificado</strong> calcula as transferências mínimas entre participantes (Pix),
					já descontando as contas e cartões de cada titular. <strong>Por destino</strong> mostra a fatia
					exata de cada pessoa por conta/cartão e eventuais ajustes entre participantes.
				</HelpTooltip>
			</h2>
			<div class="segmented segmented--sm">
				<button
					type="button"
					class="segmented__btn"
					class:segmented__btn--active={settlementView === 'SIMPLIFIED'}
					onclick={() => (settlementView = 'SIMPLIFIED')}
				>
					Simplificado
				</button>
				<button
					type="button"
					class="segmented__btn"
					class:segmented__btn--active={settlementView === 'DETAILED'}
					onclick={() => (settlementView = 'DETAILED')}
				>
					Por destino
				</button>
			</div>
		</div>
		{#if displayedPayments.length === 0}
			<p class="muted empty">Tudo quitado — nenhum pagamento necessário.</p>
		{:else}
			<ul class="settlement-list">
				{#each displayedPayments as payment (`${payment.fromMemberId}-${payment.targetKind}-${payment.targetLabel}`)}
					<li class="settlement-item">
						<span class="settlement-item__route">
							<strong>
								{memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`}
							</strong>
							<span class="muted">→</span>
							<strong>{payment.targetLabel}</strong>
							{#if settlementView === 'DETAILED' && payment.targetKind === 'MEMBER_REIMBURSEMENT'}
								<span class="badge badge--positive">Ajuste</span>
							{/if}
						</span>
						<strong class="num"><Money value={payment.amount} /></strong>
					</li>
				{/each}
			</ul>
		{/if}
	</article>

	<article class="card">
		<h2>
			Resumo por Meio de Pagamento
			<HelpTooltip>
				Cartões e contas da casa mostram o total da fatura/caixinha a pagar e a fatia de cada
				participante. Meios usados em <strong>Direto / VR / VA</strong> aparecem aqui para controle do
				gasto e são abatidos no saldo de quem pagou.
			</HelpTooltip>
		</h2>
		{#if evaluation.paymentMethods.length === 0}
			<p class="muted empty">Nenhum lançamento vinculado a meios de pagamento neste ciclo.</p>
		{:else}
			<div class="method-list">
				{#each evaluation.paymentMethods as method (method.paymentMethodId)}
					<div class="method-box">
						<div class="method-box__head">
							<div>
								<strong>{method.paymentMethodName}</strong>
								<span class="badge">{PAYMENT_METHOD_KIND_LABELS[method.kind]}</span>
							</div>
							<strong class="num"><Money value={method.totalAmount} /></strong>
						</div>
						<p class="muted method-box__owner">
							Titular: {memberNameById.get(method.ownerMemberId) ?? `#${method.ownerMemberId}`}
						</p>
						<div class="method-shares">
							{#each method.memberShares as share (share.memberId)}
								<span class="badge">
									{share.memberName}: <span class="num"><Money value={share.amount} /></span>
								</span>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</article>
</section>

<style>
	.summary-section h2,
	.two-col h2 {
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}

	.member-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 0.9rem;
	}

	.member-card {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.member-card__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.member-card__badges {
		display: inline-flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.breakdown {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.88rem;
	}

	.breakdown__row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.breakdown__row dt,
	.breakdown__row dd {
		margin: 0;
	}

	.breakdown__row--sub {
		padding-left: 0.75rem;
		font-size: 0.8rem;
	}

	.breakdown__row--total {
		padding-top: 0.4rem;
		margin-top: 0.2rem;
		border-top: 1px solid var(--border);
	}

	.breakdown__row--final {
		padding-top: 0.45rem;
		margin-top: 0.2rem;
		border-top: 1px solid var(--border);
		font-size: 0.95rem;
	}

	.two-col {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 1rem;
	}

	.settlement-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.settlement-head h2 {
		margin: 0;
	}

	.settlement-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.settlement-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface-muted);
	}

	.settlement-item__route {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.method-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.method-box {
		padding: 0.7rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	.method-box__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.method-box__head > div {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.method-box__owner {
		margin: 0.25rem 0 0.5rem;
		font-size: 0.82rem;
	}

	.method-shares {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.empty {
		margin: 0;
		font-size: 0.9rem;
	}
</style>
