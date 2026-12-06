<script lang="ts">
	import { enhance } from '$app/forms';
	import { RECURRING_AMOUNT_MODE_OPTIONS } from '#lib/bills/labels';
	import {
		defaultPaymentSource,
		encodePaymentSource,
		resolvePaymentSource
	} from '#lib/bills/payment-source';
	import type { RecurringAmountMode } from '#lib/bills/types';
	import PaymentSourceSelect from '#lib/components/bills/PaymentSourceSelect.svelte';
	import { ONE } from '#lib/finance/decimal';
	import type { RecurringTemplateRow } from '#lib/server/bills/recurring';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';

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

	/**
	 * Build initial participant selection map (all active members selected for new templates).
	 */
	function buildInitialSelection(
		template: RecurringTemplateRow | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, boolean> {
		const map: Record<number, boolean> = {};
		if (template) {
			const selectedIds = new Set(template.participants.map((p) => p.memberId));
			for (const member of memberList) {
				map[member.id] = selectedIds.has(member.id);
			}
			return map;
		}
		for (const member of memberList) {
			map[member.id] = true;
		}
		return map;
	}

	/**
	 * Build initial participant weight map.
	 */
	function buildInitialWeights(
		template: RecurringTemplateRow | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, string> {
		const map: Record<number, string> = {};
		const byId = new Map(template?.participants.map((p) => [p.memberId, p.weight]) ?? []);
		for (const member of memberList) {
			const weight = byId.get(member.id);
			map[member.id] = weight ? weight.toFixed().replace('.', ',') : '1';
		}
		return map;
	}

	let name = $derived(initialTemplate?.name ?? '');
	let dueDay = $derived(initialTemplate ? String(initialTemplate.dueDay) : '10');
	let amountMode = $derived<RecurringAmountMode>(initialTemplate?.amountMode ?? 'FIXED');
	let defaultAmountText = $derived(
		initialTemplate?.defaultAmount ? initialTemplate.defaultAmount.toFixed(2).replace('.', ',') : ''
	);
	let paymentSource = $derived(
		initialTemplate
			? encodePaymentSource(initialTemplate.paymentMethodId, initialTemplate.paidByMemberId)
			: defaultPaymentSource(paymentMethods, members)
	);
	let notesText = $derived(initialTemplate?.notes ?? '');
	let showCustomWeights = $derived(
		initialTemplate ? initialTemplate.participants.some((p) => !p.weight.eq(ONE)) : false
	);
	let selectedMap = $derived(buildInitialSelection(initialTemplate, members));
	let weightsMap = $derived(buildInitialWeights(initialTemplate, members));

	const resolvedSource = $derived(resolvePaymentSource(paymentSource, paymentMethods, members));

	const selectedCount = $derived(members.filter((m) => selectedMap[m.id]).length);

	const participantsJson = $derived(
		JSON.stringify(
			members
				.filter((member) => selectedMap[member.id])
				.map((member) => ({
					memberId: member.id,
					weight: showCustomWeights ? (weightsMap[member.id] ?? '1') : '1'
				}))
		)
	);

	/**
	 * Select all displayed members.
	 */
	function selectAllMembers(): void {
		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = true;
		}
		selectedMap = next;
	}

	/**
	 * Invert the current participant selection.
	 */
	function invertSelection(): void {
		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = !selectedMap[member.id];
		}
		selectedMap = next;
	}

	/**
	 * Toggle a single participant in the selection map.
	 */
	function toggleParticipant(memberId: number): void {
		selectedMap = { ...selectedMap, [memberId]: !selectedMap[memberId] };
	}

	/**
	 * Reset create form fields after saving a new template.
	 */
	function resetCreateForm(): void {
		name = '';
		dueDay = '10';
		amountMode = 'FIXED';
		defaultAmountText = '';
		notesText = '';
		showCustomWeights = false;
		selectedMap = buildInitialSelection(undefined, members);
		weightsMap = buildInitialWeights(undefined, members);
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
	class="recurring-form"
>
	{#if initialTemplate}
		<input type="hidden" name="id" value={initialTemplate.id} />
	{/if}
	<input type="hidden" name="amountMode" value={amountMode} />
	<input type="hidden" name="participantsJson" value={participantsJson} />
	<input type="hidden" name="paymentMethodId" value={resolvedSource.paymentMethodId ?? ''} />
	<input type="hidden" name="paidByMemberId" value={resolvedSource.paidByMemberId} />

	<div class="form-grid">
		<label class="field span-2">
			<span>Nome da conta</span>
			<input
				class="input input--lg"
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
				class="input num input--lg"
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
			<div class="segmented segmented--sm">
				{#each RECURRING_AMOUNT_MODE_OPTIONS as option (option.value)}
					<button
						type="button"
						class="segmented__btn"
						class:segmented__btn--active={amountMode === option.value}
						onclick={() => (amountMode = option.value)}
					>
						{option.label}
					</button>
				{/each}
			</div>
		</div>

		<label class="field">
			<span>
				{amountMode === 'FIXED' ? 'Valor mensal (R$)' : 'Valor estimado (opcional)'}
			</span>
			<input
				class="input num input--lg"
				name="defaultAmount"
				type="text"
				inputmode="decimal"
				placeholder={amountMode === 'FIXED' ? 'Ex: 1500,00' : 'Confirmado todo mês'}
				bind:value={defaultAmountText}
				required={amountMode === 'FIXED'}
			/>
		</label>

		<PaymentSourceSelect
			size="lg"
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
			<input class="input input--lg" name="notes" type="text" bind:value={notesText} />
		</label>
	</div>

	<div class="participants-box">
		<div class="participants-head">
			<span class="participants-title">
				Participantes padrão <span class="muted">({selectedCount} selecionado(s))</span>
			</span>
			<div class="participants-presets">
				<button type="button" class="pill pill--sm" onclick={selectAllMembers}>Todos</button>
				<button type="button" class="pill pill--sm" onclick={invertSelection}>Inverter</button>
				<button
					type="button"
					class="pill pill--sm"
					class:pill--active={showCustomWeights}
					onclick={() => (showCustomWeights = !showCustomWeights)}
				>
					Pesos personalizados
				</button>
			</div>
		</div>

		<div class="participants-list">
			{#each members as member (member.id)}
				<div class="participant-chip">
					<button
						type="button"
						class="pill"
						class:pill--active={selectedMap[member.id]}
						onclick={() => {
							toggleParticipant(member.id);
						}}
					>
						{member.name}
					</button>
					{#if showCustomWeights && selectedMap[member.id]}
						<input
							class="input num weight-input"
							type="text"
							inputmode="decimal"
							title="Peso de {member.name}"
							bind:value={weightsMap[member.id]}
						/>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	<div class="form-footer">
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

	.recurring-form {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.recurring-form .form-grid {
		margin-bottom: 0;
	}

	.participants-box {
		padding: 0.85rem;
		border: 1px solid $border;
		border-radius: 6px;
		background: $surface-muted;
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.participants-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		flex-wrap: wrap;
	}

	.participants-title {
		font-size: 0.88rem;
		font-weight: 600;
	}

	.participants-presets {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.participants-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		align-items: center;
	}

	.participant-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}

	.weight-input {
		width: 64px;
	}

	.form-footer {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
