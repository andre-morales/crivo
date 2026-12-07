<script lang="ts">
	import { enhance } from '$app/forms';
	import { DIRECT_PAYMENT_LABEL } from '#lib/bills/labels';
	import { formatYearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import type {
		InstallmentPlanSlice,
		InstallmentPlanSummary
	} from '#lib/server/bills/installments';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let expandedPlanIds = $state<Record<number, boolean>>({});
	let pendingCancelPlan = $state<InstallmentPlanSummary | null>(null);
	let cancelFormEl = $state<HTMLFormElement | null>(null);

	/**
	 * Toggle the slice breakdown drawer for a specific installment plan.
	 */
	function togglePlan(planId: number): void {
		expandedPlanIds = { ...expandedPlanIds, [planId]: !expandedPlanIds[planId] };
	}

	/**
	 * Format the cycle/materialization status label for a single installment slice.
	 */
	function sliceStatusLabel(slice: InstallmentPlanSlice): string {
		if (slice.isClosedCycle) return 'Ciclo fechado';
		return slice.hasCycle ? 'Aberto' : 'Prevista';
	}
</script>

<section class="page-head">
	<div>
		<h1>Parcelas</h1>
		<p class="muted">
			Acompanhe despesas parceladas. Novos parcelamentos são lançados diretamente na página no
			ciclo.
		</p>
	</div>
</section>

{#if form?.error}
	<Callout variant="error">{form.error}</Callout>
{/if}
{#if form?.success}
	<Callout variant="success">{form.success}</Callout>
{/if}

<div class="stack">
	<section class="kpi-grid">
		<article class="card kpi">
			<span class="kpi__label">Planos ativos</span>
			<strong class="kpi__value num">{data.activePlansCount}</strong>
			<span class="kpi__sub muted">Com parcelas em ciclos abertos ou futuros</span>
		</article>
		<article class="card kpi">
			<span class="kpi__label">Saldo restante</span>
			<strong class="kpi__value"><Money value={data.totalRemainingAmount} /></strong>
			<span class="kpi__sub muted">Soma das parcelas ainda não fechadas</span>
		</article>
		<article class="card kpi">
			<span class="kpi__label">Meses futuros</span>
			<strong class="kpi__value num">{data.monthlyCommitments.length}</strong>
			<span class="kpi__sub muted">Competências com parcelas previstas</span>
		</article>
	</section>

	{#if data.monthlyCommitments.length > 0}
		<section class="card">
			<h2 class="section-title">Compromisso por mês</h2>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Mês de referência</th>
							<th class="num-right">Parcelas</th>
							<th class="num-right">Total comprometido</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.monthlyCommitments as item (item.referenceMonth)}
							<tr>
								<td class="num"><strong>{formatYearMonth(item.referenceMonth)}</strong></td>
								<td class="num num-right">{item.sliceCount}</td>
								<td class="num num-right"><strong><Money value={item.totalAmount} /></strong></td>
								<td>
									{#if item.hasCycle}
										<a href="/bills/month/{item.referenceMonth}" class="inline-link">
											Ver no rateio →
										</a>
									{:else}
										<span class="muted">Ciclo não aberto</span>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	<section class="card">
		<h2 class="section-title">Planos parcelados ({data.plans.length})</h2>
		{#if data.plans.length === 0}
			<p class="muted empty">
				Nenhuma compra parcelada registrada ainda. Abra um ciclo no
				<a href="/bills" class="inline-link">Dashboard</a>, registre uma despesa e informe 2 ou mais
				parcelas.
			</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Compra</th>
							<th>Meio / Pagador</th>
							<th>Data</th>
							<th class="num-right">Total</th>
							<th class="num-right">Progresso</th>
							<th class="num-right">Restante</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.plans as plan (plan.id)}
							<tr>
								<td>
									<strong>{plan.description}</strong>
									{#if plan.notes}
										<div class="sub muted">{plan.notes}</div>
									{/if}
								</td>
								<td>
									<div>{plan.paymentMethodName ?? DIRECT_PAYMENT_LABEL}</div>
									<div class="sub muted">
										{plan.paymentMethodId === null || plan.paymentMethodKind === 'DEBIT'
											? 'Abate para'
											: 'Titular'}: {plan.paidByMemberName}
									</div>
								</td>
								<td class="num muted">{isoToBrDate(plan.purchaseDate)}</td>
								<td class="num num-right"><Money value={plan.totalAmount} /></td>
								<td class="num num-right">
									<span class="badge">
										{plan.closedSlicesCount}/{plan.installmentCount} fechadas
									</span>
								</td>
								<td class="num num-right">
									<strong><Money value={plan.remainingAmount} /></strong>
								</td>
								<td>
									<div class="row-actions">
										<button
											type="button"
											class="btn btn--text btn--sm"
											onclick={() => {
												togglePlan(plan.id);
											}}
										>
											{expandedPlanIds[plan.id] ? 'Ocultar parcelas' : 'Ver parcelas'}
										</button>
										{#if plan.openSlicesCount > 0}
											<button
												type="button"
												class="btn btn--text btn--danger btn--sm"
												onclick={() => (pendingCancelPlan = plan)}
											>
												Cancelar futuras
											</button>
										{/if}
									</div>
								</td>
							</tr>
							{#if expandedPlanIds[plan.id]}
								<tr class="slices-row">
									<td colspan="7">
										<div class="slices-grid">
											{#each plan.slices as slice (slice.referenceMonth)}
												<div class="slice-pill">
													<span class="num">
														<strong>{slice.installmentNumber}/{slice.installmentTotal}</strong>
													</span>
													{#if slice.hasCycle}
														<a href="/bills/month/{slice.referenceMonth}" class="inline-link num">
															{formatYearMonth(slice.referenceMonth)}
														</a>
													{:else}
														<span class="num muted">{formatYearMonth(slice.referenceMonth)}</span>
													{/if}
													<span class="num"><Money value={slice.amount} /></span>
													<span class="badge" class:badge--positive={slice.isClosedCycle}>
														{sliceStatusLabel(slice)}
													</span>
												</div>
											{/each}
										</div>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
</div>

<form
	bind:this={cancelFormEl}
	method="POST"
	action="?/cancelFuture"
	use:enhance={() =>
		async ({ update }) => {
			pendingCancelPlan = null;
			await update();
		}}
	class="hidden-form"
>
	<input type="hidden" name="planId" value={pendingCancelPlan?.id ?? ''} />
</form>

<ConfirmDialog
	open={pendingCancelPlan !== null}
	title="Cancelar parcelas futuras"
	confirmLabel="Cancelar parcelas"
	danger={true}
	onCancel={() => (pendingCancelPlan = null)}
	onConfirm={() => cancelFormEl?.requestSubmit()}
>
	{#if pendingCancelPlan}
		Remover todas as <strong>{pendingCancelPlan.openSlicesCount}</strong> parcela(s) em aberto de
		<strong>{pendingCancelPlan.description}</strong>? Parcelas de ciclos já fechados serão
		preservadas.
	{/if}
</ConfirmDialog>

<style lang="scss">
	@use 'tokens' as *;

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

	.row-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
	}

	.slices-row {
		background: $surface-muted;
	}

	.slices-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.35rem 0;
	}

	.slice-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.65rem;
		border: 1px solid $border;
		border-radius: $card-radius;
		background: $surface;
		font-size: 0.84rem;
	}

	.empty {
		margin: 0;
		font-size: 0.92rem;
	}

	.hidden-form {
		display: none;
	}

	table td {
		white-space: nowrap;
	}
</style>
