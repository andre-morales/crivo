<script lang="ts">
	import { enhance } from '$app/forms';
	import { DIRECT_PAYMENT_LABEL, RECURRING_AMOUNT_MODE_LABELS } from '#lib/bills/labels';
	import Money from '#lib/components/format/Money.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import type { RecurringTemplateRow } from '#lib/server/bills/recurring';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';
	import type { ActionData, PageData } from './$types';
	import RecurringTemplateForm from './RecurringTemplateForm.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let createModalOpen = $state(false);
	let editingTemplate = $state<RecurringTemplateRow | null>(null);
	let pendingDeleteTemplate = $state<RecurringTemplateRow | null>(null);
	let deleteFormEl = $state<HTMLFormElement | null>(null);

	$effect(() => {
		if (form?.formError && form.actionKind === 'create') {
			createModalOpen = true;
		}
	});

	/**
	 * Format the default participant list concisely for display in the templates table.
	 */
	function formatParticipantsSummary(template: RecurringTemplateRow): string {
		if (
			data.activeMembers.length > 0 &&
			template.participants.length === data.activeMembers.length &&
			data.activeMembers.every((m) => template.participants.some((p) => p.memberId === m.id))
		) {
			return `Todos (${template.participants.length})`;
		}
		return template.participants.map((p) => p.memberName).join(', ');
	}

	/**
	 * Merge active members with any historical member referenced by the template being edited.
	 */
	function membersForTemplate(template: RecurringTemplateRow): BillMemberRow[] {
		const activeIds = new Set(data.activeMembers.map((m) => m.id));
		const extras = data.allMembers.filter(
			(m) =>
				!activeIds.has(m.id) &&
				(m.id === template.paidByMemberId || template.participants.some((p) => p.memberId === m.id))
		);
		return [...data.activeMembers, ...extras];
	}

	/**
	 * Return active payment methods plus any inactive method still referenced by the edited template.
	 */
	function methodsForTemplate(template: RecurringTemplateRow): PaymentMethodRow[] {
		return data.allPaymentMethods.filter((m) => m.active || m.id === template.paymentMethodId);
	}
</script>

<section class="page-head">
	<div>
		<h1>Contas Fixas</h1>
		<p class="muted">
			Contas recorrentes da casa são lançadas automaticamente ao abrir um novo ciclo mensal.
		</p>
	</div>
	{#if data.activeMembers.length > 0}
		<button class="btn btn--filled btn--lg" type="button" onclick={() => (createModalOpen = true)}>
			+ Nova conta fixa
		</button>
	{/if}
</section>

{#if form?.error}
	<Callout variant="error">{form.error}</Callout>
{/if}
{#if form?.success}
	<Callout variant="success">{form.success}</Callout>
{/if}

{#if data.activeMembers.length === 0}
	<section class="card empty-card">
		<h2>Pré-requisitos pendentes</h2>
		<p class="muted">Cadastre ao menos um participante ativo antes de criar contas fixas.</p>
		<a href="/bills/settings" class="btn btn--filled btn--lg">Ir para Cadastros →</a>
	</section>
{:else}
	<section class="card">
		<h2 class="section-title">Modelos cadastrados ({data.templates.length})</h2>
		{#if data.templates.length === 0}
			<p class="muted empty">
				Nenhuma conta fixa cadastrada ainda. Use <strong>+ Nova conta fixa</strong> para começar.
			</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Conta</th>
							<th>Vencimento</th>
							<th>Modo</th>
							<th class="num-right">Valor padrão</th>
							<th>Meio / Pagador</th>
							<th>Participantes</th>
							<th>Status</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.templates as template (template.id)}
							<tr>
								<td>
									<strong>{template.name}</strong>
									{#if template.notes}
										<div class="sub muted">{template.notes}</div>
									{/if}
								</td>
								<td class="num">Dia {template.dueDay}</td>
								<td>
									<span class="badge">{RECURRING_AMOUNT_MODE_LABELS[template.amountMode]}</span>
								</td>
								<td class="num num-right">
									{#if template.defaultAmount !== null}
										<Money value={template.defaultAmount} />
									{:else}
										<span class="muted">Variável</span>
									{/if}
								</td>
								<td>
									<div>{template.paymentMethodName ?? DIRECT_PAYMENT_LABEL}</div>
									<div class="sub muted">
										{template.paymentMethodId === null || template.paymentMethodKind === 'DEBIT'
											? 'Abate para'
											: 'Titular'}: {template.paidByMemberName}
									</div>
								</td>
								<td class="muted">{formatParticipantsSummary(template)}</td>
								<td>
									<span class="badge" class:badge--positive={template.active}>
										{template.active ? 'Ativa' : 'Inativa'}
									</span>
								</td>
								<td>
									<div class="row-actions">
										<button
											type="button"
											class="btn btn--text btn--sm"
											onclick={() => (editingTemplate = template)}
										>
											Editar
										</button>
										<form method="POST" action="?/toggleTemplate" use:enhance>
											<input type="hidden" name="id" value={template.id} />
											<input type="hidden" name="active" value={String(!template.active)} />
											<button type="submit" class="btn btn--text btn--sm">
												{template.active ? 'Desativar' : 'Ativar'}
											</button>
										</form>
										<button
											type="button"
											class="btn btn--text btn--danger btn--sm"
											onclick={() => (pendingDeleteTemplate = template)}
										>
											Remover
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
{/if}

<ModalDialog
	open={createModalOpen}
	title="Nova conta fixa"
	size="lg"
	onClose={() => (createModalOpen = false)}
>
	{#if form?.formError && form.actionKind === 'create'}
		<Callout variant="error">{form.formError}</Callout>
	{/if}
	<RecurringTemplateForm
		members={data.activeMembers}
		paymentMethods={data.paymentMethods}
		action="?/createTemplate"
		submitLabel="Salvar conta fixa"
		onSaved={() => (createModalOpen = false)}
		onCancel={() => (createModalOpen = false)}
	/>
</ModalDialog>

<ModalDialog
	open={editingTemplate !== null}
	title="Editar conta fixa"
	size="lg"
	onClose={() => (editingTemplate = null)}
>
	{#if form?.formError && form.actionKind === 'edit'}
		<Callout variant="error">{form.formError}</Callout>
	{/if}
	{#if editingTemplate}
		<RecurringTemplateForm
			members={membersForTemplate(editingTemplate)}
			paymentMethods={methodsForTemplate(editingTemplate)}
			action="?/updateTemplate"
			submitLabel="Salvar alterações"
			initialTemplate={editingTemplate}
			onSaved={() => (editingTemplate = null)}
			onCancel={() => (editingTemplate = null)}
		/>
	{/if}
</ModalDialog>

<form
	bind:this={deleteFormEl}
	method="POST"
	action="?/deleteTemplate"
	use:enhance={() =>
		async ({ update }) => {
			pendingDeleteTemplate = null;
			await update();
		}}
	class="hidden-form"
>
	<input type="hidden" name="id" value={pendingDeleteTemplate?.id ?? ''} />
</form>

<ConfirmDialog
	open={pendingDeleteTemplate !== null}
	title="Remover conta fixa"
	confirmLabel="Remover"
	danger={true}
	onCancel={() => (pendingDeleteTemplate = null)}
	onConfirm={() => deleteFormEl?.requestSubmit()}
>
	{#if pendingDeleteTemplate}
		Remover o modelo <strong>{pendingDeleteTemplate.name}</strong>? Lançamentos já criados em ciclos
		anteriores serão preservados.
	{/if}
</ConfirmDialog>

<style>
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

	.empty {
		margin: 0;
		font-size: 0.92rem;
	}

	.hidden-form {
		display: none;
	}
</style>
