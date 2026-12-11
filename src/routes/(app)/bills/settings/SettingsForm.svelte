<script lang="ts">
	import type Decimal from 'decimal.js';
	import { enhance } from '$app/forms';
	import { PAYMENT_METHOD_KIND_OPTIONS } from '#lib/bills/labels';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';
	import { formatDecimalInput, HUNDRED } from '#lib/utils/decimal';

	type Props =
		| {
				entity: 'member';
				action: string;
				submitLabel: string;
				initial?: BillMemberRow | null;
				onSuccess?: () => void;
		  }
		| {
				entity: 'paymentMethod';
				action: string;
				submitLabel: string;
				members: ReadonlyArray<{ id: number; name: string }>;
				initial?: PaymentMethodRow | null;
				onSuccess?: () => void;
		  };

	const props: Props = $props();

	/**
	 * Format a stored fractional cap (e.g. 0.30) as a percentage input string (e.g. "30").
	 */
	function formatCapInput(value: Decimal | null): string {
		if (!value) return '';
		return formatDecimalInput(value.times(HUNDRED).toDecimalPlaces(2));
	}
</script>

<form
	method="POST"
	action={props.action}
	use:enhance={() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				props.onSuccess?.();
			}
		}}
	class={['form-grid', { 'edit-grid': Boolean(props.initial) }]}
>
	{#if props.initial}
		<input type="hidden" name="id" value={props.initial.id} />
	{/if}

	<label class="field">
		<span>Nome</span>
		<input
			class="input"
			name="name"
			type="text"
			value={props.initial?.name ?? ''}
			placeholder={props.entity === 'member'
				? 'Ex: Maria'
				: 'Ex: Cartão XP, Conta da Casa, VR Alelo'}
			required
		/>
	</label>

	{#if props.entity === 'member'}
		<label class="field">
			<span>Renda padrão (R$, opcional)</span>
			<input
				class="input num"
				name="defaultIncome"
				type="text"
				inputmode="decimal"
				value={props.initial ? formatDecimalInput(props.initial.defaultIncome, 2) : ''}
				placeholder="Ex: 5000,00"
			/>
		</label>
		<label class="field">
			<span>Teto de renda (%, opcional)</span>
			<input
				class="input num"
				name="incomeCapPercent"
				type="text"
				inputmode="decimal"
				value={props.initial ? formatCapInput(props.initial.incomeCapPercent) : ''}
				placeholder="Ex: 30"
			/>
		</label>
		<label class="field">
			<span>Peso padrão</span>
			<input
				class="input num"
				name="defaultWeight"
				type="text"
				inputmode="decimal"
				value={props.initial ? formatDecimalInput(props.initial.defaultWeight) : '1'}
			/>
		</label>
	{:else}
		<label class="field">
			<span>
				Tipo
				<HelpTooltip>
					<strong>Crédito:</strong> acumula gastos a quitar no Acerto Final. Ex: cartão de crédito,
					conta ou caixinha compartilhada, boletos.
					<br />
					<br />
					<strong>Débito:</strong> gasto pago na hora e que gera abate direto no saldo do titular. Ex:
					conta corrente, Pix, benefícios VR/VA.
				</HelpTooltip>
			</span>
			<select class="input" name="kind" value={props.initial?.kind ?? undefined} required>
				{#each PAYMENT_METHOD_KIND_OPTIONS as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		</label>
		<label class="field">
			<span>Titular</span>
			<select
				class="input"
				name="ownerMemberId"
				value={props.initial?.ownerMemberId ?? undefined}
				required
			>
				{#each props.members as member (member.id)}
					<option value={member.id}>{member.name}</option>
				{/each}
			</select>
		</label>
		<label class="field">
			<span>Dia fechamento (opcional)</span>
			<input
				class="input num"
				name="closingDay"
				type="number"
				min="1"
				max="31"
				value={props.initial?.closingDay ?? ''}
				placeholder="Ex: 10"
			/>
		</label>
		<label class="field">
			<span>Dia vencimento (opcional)</span>
			<input
				class="input num"
				name="dueDay"
				type="number"
				min="1"
				max="31"
				value={props.initial?.dueDay ?? ''}
				placeholder="Ex: 15"
			/>
		</label>
	{/if}

	<label class="field">
		<span>Observações (opcional)</span>
		<input
			class="input"
			name="notes"
			type="text"
			value={props.initial?.notes ?? ''}
			placeholder={props.entity === 'member' ? 'Ex: Titular' : 'Ex: Fatura compartilhada'}
		/>
	</label>

	<div class="action">
		<button class="btn btn--filled" type="submit">{props.submitLabel}</button>
	</div>
</form>

<style lang="scss">
	.action {
		display: flex;
		align-items: flex-end;
	}

	.edit-grid {
		margin-bottom: 0;
	}
</style>
