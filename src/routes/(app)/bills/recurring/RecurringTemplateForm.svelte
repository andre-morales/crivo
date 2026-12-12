<script lang="ts">
	import { enhance } from '$app/forms';
	import { RECURRING_AMOUNT_MODE_OPTIONS } from '#lib/bills/labels';
	import {
		defaultPaymentSource,
		encodePaymentSource,
		resolvePaymentSource
	} from '#lib/bills/payment-source';
	import type { RecurringAmountMode } from '#lib/bills/types';
	import ParticipantSelect from '#lib/components/bills/ParticipantSelect.svelte';
	import PaymentSourceSelect from '#lib/components/bills/PaymentSourceSelect.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { RecurringTemplateRow } from '#lib/server/bills/recurring';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';
	import { formatDecimalInput } from '#lib/utils/decimal';

	interface Props {
		members: BillMemberRow[];
		paymentMethods: PaymentMethodRow[];
		action: string;
		submitLabel: string;
		initialTemplate?: RecurringTemplateRow;
		onSaved?: () => void;
		onCancel?: () => void;
	}

	const {
		members,
		paymentMethods,
		action,
		submitLabel,
		initialTemplate,
		onSaved,
		onCancel
	}: Props = $props();

	let name = $derived(initialTemplate?.name ?? '');
	let dueDay = $derived(initialTemplate ? String(initialTemplate.dueDay) : '10');
	let amountMode = $derived<RecurringAmountMode>(initialTemplate?.amountMode ?? 'FIXED');
	let defaultAmountText = $derived(formatDecimalInput(initialTemplate?.defaultAmount, 2));
	let paymentSource = $derived(
		initialTemplate
			? encodePaymentSource(initialTemplate.paymentMethodId, initialTemplate.paidByMemberId)
			: defaultPaymentSource(paymentMethods, members)
	);
	let notesText = $derived(initialTemplate?.notes ?? '');
	let participantsResetKey = $state(0);

	const resolvedSource = $derived(resolvePaymentSource(paymentSource, paymentMethods, members));

	/**
	 * Reset create form fields after saving a new template.
	 */
	function resetCreateForm(): void {
		name = '';
		dueDay = '10';
		amountMode = 'FIXED';
		defaultAmountText = '';
		notesText = '';
		participantsResetKey += 1;
	}
</script>

<form
	method="POST"
	{action}
	use:enhance={() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				if (!initialTemplate) {
					resetCreateForm();
				}
				onSaved?.();
			}
		}}
	class="form"
>
	{#if initialTemplate}
		<input type="hidden" name="id" value={initialTemplate.id} />
	{/if}
	<input type="hidden" name="amountMode" value={amountMode} />
	<input type="hidden" name="paymentMethodId" value={resolvedSource.paymentMethodId ?? ''} />
	<input type="hidden" name="paidByMemberId" value={resolvedSource.paidByMemberId} />

	<div class="form-grid">
		<label class="field span-2">
			<span>Nome da conta</span>
			<input
				class="input"
				name="name"
				type="text"
				placeholder="Ex: Aluguel, Energia, Internet"
				bind:value={name}
				required
			/>
		</label>

		<label class="field">
			<span>Dia de vencimento</span>
			<input
				class="input num"
				name="dueDay"
				type="number"
				min="1"
				max="31"
				bind:value={dueDay}
				required
			/>
		</label>

		<div class="field">
			<span>Modo de valor</span>
			<SegmentedControl
				options={RECURRING_AMOUNT_MODE_OPTIONS}
				value={amountMode}
				onChange={(next: RecurringAmountMode) => {
					amountMode = next;
				}}
			/>
		</div>

		<label class="field">
			<span>
				{amountMode === 'FIXED' ? 'Valor mensal (R$)' : 'Valor estimado (opcional)'}
			</span>
			<input
				class="input num"
				name="defaultAmount"
				type="text"
				inputmode="decimal"
				placeholder={amountMode === 'FIXED' ? 'Ex: 1500,00' : 'Confirmado todo mês'}
				bind:value={defaultAmountText}
				required={amountMode === 'FIXED'}
			/>
		</label>

		<PaymentSourceSelect
			{members}
			{paymentMethods}
			value={paymentSource}
			onChange={(next: string) => {
				paymentSource = next;
			}}
			label="Pago via"
		/>

		<label class="field span-2">
			<span>Observações (opcional)</span>
			<input class="input" name="notes" type="text" bind:value={notesText} />
		</label>
	</div>

	<ParticipantSelect
		{members}
		initialParticipants={initialTemplate?.participants}
		title="Participantes padrão"
		resetKey={participantsResetKey}
	/>

	<div class="actions">
		{#if onCancel}
			<button class="btn btn--outlined btn--lg" type="button" onclick={onCancel}>Cancelar</button>
		{/if}
		<button class="btn btn--filled btn--lg" type="submit" disabled={members.length === 0}>
			{submitLabel}
		</button>
	</div>
</form>

<style lang="scss">
	@use 'tokens' as *;

	.form {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;

		.form-grid {
			margin-bottom: 0;
		}
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
