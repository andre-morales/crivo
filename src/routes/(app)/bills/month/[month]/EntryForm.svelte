<script lang="ts">
	import { enhance } from '$app/forms';
	import { BILL_ENTRY_KIND_OPTIONS, BILL_SPLIT_SCOPE_OPTIONS } from '#lib/bills/labels';
	import {
		defaultPaymentSource,
		encodePaymentSource,
		resolvePaymentSource
	} from '#lib/bills/payment-source';
	import type { BillEntryKind, BillSplitScope } from '#lib/bills/types';
	import {
		addMonths,
		formatYearMonth,
		suggestReferenceMonth,
		toYearMonth,
		type YearMonth
	} from '#lib/bills/year-month';
	import ParticipantSelect from '#lib/components/bills/ParticipantSelect.svelte';
	import PaymentSourceSelect from '#lib/components/bills/PaymentSourceSelect.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { formatDecimalInput, parseDecimalInput, roundMoney, ZERO } from '#lib/utils/decimal';
	import type { BillEntryRow } from '#lib/server/bills/cycles';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';
	import { type IsoDate, toIsoDate } from '#lib/utils/date';

	interface Props {
		referenceMonth: YearMonth;
		todayIso: IsoDate;
		members: BillMemberRow[];
		paymentMethods: PaymentMethodRow[];
		action: string;
		submitLabel: string;
		initialEntry?: BillEntryRow;
		error?: string | null;
		onSaved?: () => void;
	}

	const {
		referenceMonth,
		todayIso,
		members,
		paymentMethods,
		action,
		submitLabel,
		initialEntry,
		error = null,
		onSaved
	}: Props = $props();

	let kind = $derived<BillEntryKind>(initialEntry?.kind ?? 'EXPENSE');
	let splitScope = $derived<BillSplitScope>(initialEntry?.splitScope ?? 'SHARED');
	let paymentSource = $derived(
		initialEntry
			? encodePaymentSource(initialEntry.paymentMethodId, initialEntry.paidByMemberId)
			: defaultPaymentSource(paymentMethods, members)
	);
	let inflowMemberId = $derived(
		initialEntry?.paidByMemberId ?? (members.length > 0 ? members[0].id : 0)
	);
	let description = $derived(initialEntry?.description ?? '');
	let amountText = $derived(formatDecimalInput(initialEntry?.amount, 2));
	const dateValue = $derived<string>(initialEntry?.date ?? todayIso);
	let notesText = $derived(initialEntry?.notes ?? '');
	let installmentCount = $state(1);
	let firstMonthOverride = $state<YearMonth | null>(null);
	let participantsResetKey = $state(0);

	const resolvedSource = $derived(resolvePaymentSource(paymentSource, paymentMethods, members));

	const selectedMethod = $derived(
		resolvedSource.paymentMethodId === null
			? null
			: (paymentMethods.find((method) => method.id === resolvedSource.paymentMethodId) ?? null)
	);

	const suggestedFirstMonth = $derived.by(() => {
		try {
			return suggestReferenceMonth(toIsoDate(dateValue), selectedMethod?.closingDay ?? null);
		} catch {
			return referenceMonth;
		}
	});

	const effectiveFirstMonth = $derived(firstMonthOverride ?? suggestedFirstMonth);

	const installmentPreview = $derived.by(() => {
		if (initialEntry || kind !== 'EXPENSE' || installmentCount <= 1) {
			return null;
		}
		const lastMonth = addMonths(effectiveFirstMonth, installmentCount - 1);
		let perSliceText = '';
		const trimmed = amountText.trim();
		if (trimmed) {
			try {
				const total = parseDecimalInput(trimmed);
				if (total.gt(ZERO)) {
					const approx = formatDecimalInput(roundMoney(total.div(installmentCount)), 2);
					perSliceText = ` (~R$ ${approx}/mês)`;
				}
			} catch {
				perSliceText = '';
			}
		}
		return `${installmentCount}x${perSliceText} — ${formatYearMonth(effectiveFirstMonth)} a ${formatYearMonth(lastMonth)}`;
	});

	const effectiveScope = $derived<BillSplitScope>(kind === 'CASH_INFLOW' ? 'SHARED' : splitScope);

	/**
	 * Switch between Despesa and Reembolso, resetting installment state on inflow.
	 */
	function handleKindChange(nextKind: BillEntryKind): void {
		kind = nextKind;
		if (nextKind !== 'EXPENSE') {
			installmentCount = 1;
			firstMonthOverride = null;
		}
	}

	/**
	 * Reset fields after submitting a new entry (when not editing an existing row).
	 */
	function resetCreateForm(): void {
		description = '';
		amountText = '';
		notesText = '';
		splitScope = 'SHARED';
		installmentCount = 1;
		firstMonthOverride = null;
		participantsResetKey += 1;
	}
</script>

{#if error}
	<Callout variant="error">{error}</Callout>
{/if}

<form
	method="POST"
	{action}
	use:enhance={() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				if (!initialEntry) {
					resetCreateForm();
				}
				onSaved?.();
			}
		}}
	class="entry-form"
>
	{#if initialEntry}
		<input type="hidden" name="id" value={initialEntry.id} />
	{:else}
		<input type="hidden" name="referenceMonth" value={referenceMonth} />
	{/if}
	<input type="hidden" name="kind" value={kind} />
	<input type="hidden" name="splitScope" value={effectiveScope} />

	<div class="form-grid">
		<div class="field">
			<span>
				Tipo
				<HelpTooltip>
					<strong>Despesa:</strong> Gasto lançado em um meio (Crédito ou Débito) ou pago diretamente
					por um participante (abate).
					<br />
					<br />
					<strong>Reembolso:</strong> Entra no caixa de quem recebeu e reduz a parte compartilhada dos
					participantes.
				</HelpTooltip>
			</span>
			<SegmentedControl
				options={BILL_ENTRY_KIND_OPTIONS}
				value={kind}
				onChange={handleKindChange}
			/>
		</div>

		{#if kind === 'CASH_INFLOW'}
			<input type="hidden" name="paymentMethodId" value="" />
			<label class="field">
				<span>Recebido por (entra em caixa)</span>
				<select class="input" name="paidByMemberId" bind:value={inflowMemberId} required>
					{#each members as member (member.id)}
						<option value={member.id}>{member.name}</option>
					{/each}
				</select>
			</label>
		{:else}
			<input type="hidden" name="paymentMethodId" value={resolvedSource.paymentMethodId ?? ''} />
			<input type="hidden" name="paidByMemberId" value={resolvedSource.paidByMemberId} />
			<PaymentSourceSelect
				{members}
				{paymentMethods}
				value={paymentSource}
				onChange={(next: string) => {
					paymentSource = next;
				}}
				label="Pago via"
			>
				{#snippet tooltip()}
					<HelpTooltip>
						Escolha um meio de <strong>Crédito</strong> (entra como destino a quitar no Acerto
						Final), um meio de <strong>Débito</strong> (como conta ativa ou VR/VA — gera abate) ou
						diretamente uma <strong>Pessoa</strong> (Pix/dinheiro que gera abate automático).
					</HelpTooltip>
				{/snippet}
			</PaymentSourceSelect>
		{/if}

		{#if kind !== 'CASH_INFLOW'}
			<div class="field">
				<span>
					Escopo
					<HelpTooltip>
						<strong>Compartilhada</strong> entra no rateio protegido pelo teto de renda dos membros.
						<strong>Pessoal</strong> fica fora do teto protetivo e é somada por cima da cota de cada participante
						selecionado.
					</HelpTooltip>
				</span>
				<SegmentedControl
					options={BILL_SPLIT_SCOPE_OPTIONS}
					value={splitScope}
					onChange={(next: BillSplitScope) => {
						splitScope = next;
					}}
				/>
			</div>
		{/if}

		{#if !initialEntry && kind === 'EXPENSE'}
			<label class="field">
				<span>
					Parcelas
					<HelpTooltip>
						Use <strong>1</strong> para compra à vista ou informe de <strong>2 a 60</strong> para parcelar
						automaticamente nos próximos meses.
					</HelpTooltip>
				</span>
				<input
					class="input num"
					name="installmentCount"
					type="number"
					min="1"
					max="60"
					bind:value={installmentCount}
				/>
			</label>

			{#if installmentCount > 1}
				<label class="field">
					<span>1ª parcela (mês)</span>
					<input
						class="input num"
						name="firstReferenceMonth"
						type="month"
						value={effectiveFirstMonth}
						onchange={(event) => {
							const raw = event.currentTarget.value.trim();
							if (!raw) {
								firstMonthOverride = null;
								return;
							}
							try {
								firstMonthOverride = toYearMonth(raw);
							} catch {
								firstMonthOverride = null;
							}
						}}
					/>
				</label>
			{/if}
		{/if}

		<label class="field span-2 grid-row-break">
			<span>Descrição</span>
			<input
				class="input"
				name="description"
				type="text"
				placeholder="Ex: Café da família, Presente pro irmão, Energia"
				bind:value={description}
				required
			/>
		</label>

		<label class="field">
			<span>Valor (R$)</span>
			<input
				class="input num"
				name="amount"
				type="text"
				inputmode="decimal"
				placeholder="Ex: 150,00"
				bind:value={amountText}
				required
			/>
		</label>

		<label class="field">
			<span>Data</span>
			<DateInput name="date" value={dateValue} required />
		</label>

		<label class="field">
			<span>Observações (opcional)</span>
			<input class="input" name="notes" type="text" bind:value={notesText} />
		</label>
	</div>

	{#if installmentPreview}
		<p class="muted installment-preview">{installmentPreview}</p>
	{/if}

	<ParticipantSelect
		{members}
		initialParticipants={initialEntry?.participants}
		title={kind === 'CASH_INFLOW' ? 'Crédito dividido entre' : 'Quem paga'}
		resetKey={participantsResetKey}
		onSelectAll={() => {
			splitScope = 'SHARED';
		}}
	/>

	<div class="entry-form__footer">
		<button class="btn btn--filled btn--lg" type="submit" disabled={members.length === 0}>
			{submitLabel}
		</button>
	</div>
</form>

<style lang="scss">
	@use 'tokens' as *;

	.entry-form {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.entry-form .form-grid {
		margin-bottom: 0;
	}

	.entry-form__footer {
		display: flex;
		justify-content: flex-start;
	}

	.grid-row-break {
		grid-column-start: 1;
	}

	.installment-preview {
		grid-column: 1 / -1;
		margin: 0;
		font-size: 0.84rem;
	}
</style>
