<script lang="ts">
	import { enhance } from '$app/forms';
	import { BILL_ENTRY_KIND_OPTIONS } from '#lib/bills/labels';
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
	import PaymentSourceSelect from '#lib/components/bills/PaymentSourceSelect.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { d, ONE, roundMoney, ZERO } from '#lib/finance/decimal';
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
		onSaved
	}: Props = $props();

	/**
	 * Build the initial participant selection map (all members checked for new entries).
	 */
	function buildInitialSelection(
		entry: BillEntryRow | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, boolean> {
		const map: Record<number, boolean> = {};
		if (entry) {
			const selectedIds = new Set(entry.participants.map((p) => p.memberId));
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
	 * Build the initial participant weight map.
	 */
	function buildInitialWeights(
		entry: BillEntryRow | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, string> {
		const map: Record<number, string> = {};
		const byId = new Map(entry?.participants.map((p) => [p.memberId, p.weight]) ?? []);
		for (const member of memberList) {
			const weight = byId.get(member.id);
			map[member.id] = weight ? weight.toFixed().replace('.', ',') : '1';
		}
		return map;
	}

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
	let amountText = $derived(initialEntry ? initialEntry.amount.toFixed(2).replace('.', ',') : '');
	const dateValue = $derived<string>(initialEntry?.date ?? todayIso);
	let notesText = $derived(initialEntry?.notes ?? '');
	let showCustomWeights = $derived(
		initialEntry ? initialEntry.participants.some((p) => !p.weight.eq(ONE)) : false
	);
	let selectedMap = $derived(buildInitialSelection(initialEntry, members));
	let weightsMap = $derived(buildInitialWeights(initialEntry, members));
	let installmentCount = $state(1);
	let firstMonthOverride = $state<YearMonth | null>(null);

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
		const clean = amountText.trim().replace(',', '.');
		if (clean) {
			try {
				const total = d(clean);
				if (total.gt(ZERO)) {
					const approx = roundMoney(total.div(installmentCount)).toFixed(2).replace('.', ',');
					perSliceText = ` (~R$ ${approx}/mês)`;
				}
			} catch {
				perSliceText = '';
			}
		}
		return `${installmentCount}x${perSliceText} — ${formatYearMonth(effectiveFirstMonth)} a ${formatYearMonth(lastMonth)}`;
	});

	const effectiveScope = $derived<BillSplitScope>(kind === 'CASH_INFLOW' ? 'SHARED' : splitScope);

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
	 * Select all displayed members and switch to shared split scope.
	 */
	function selectAllMembers(): void {
		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = true;
		}
		selectedMap = next;
		splitScope = 'SHARED';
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
	 * Reset fields after submitting a new entry (when not editing an existing row).
	 */
	function resetCreateForm(): void {
		description = '';
		amountText = '';
		notesText = '';
		splitScope = 'SHARED';
		showCustomWeights = false;
		installmentCount = 1;
		firstMonthOverride = null;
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
	<input type="hidden" name="participantsJson" value={participantsJson} />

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
			<div class="segmented segmented--sm">
				{#each BILL_ENTRY_KIND_OPTIONS as option (option.value)}
					<button
						type="button"
						class="segmented__btn"
						class:segmented__btn--active={kind === option.value}
						onclick={() => {
							handleKindChange(option.value);
						}}
					>
						{option.label}
					</button>
				{/each}
			</div>
		</div>

		{#if kind === 'CASH_INFLOW'}
			<input type="hidden" name="paymentMethodId" value="" />
			<label class="field">
				<span>Recebido por (entra em caixa)</span>
				<select class="input input--lg" name="paidByMemberId" bind:value={inflowMemberId} required>
					{#each members as member (member.id)}
						<option value={member.id}>{member.name}</option>
					{/each}
				</select>
			</label>
		{:else}
			<input type="hidden" name="paymentMethodId" value={resolvedSource.paymentMethodId ?? ''} />
			<input type="hidden" name="paidByMemberId" value={resolvedSource.paidByMemberId} />
			<PaymentSourceSelect
				size="lg"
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
				<div class="segmented segmented--sm">
					<button
						type="button"
						class="segmented__btn"
						class:segmented__btn--active={splitScope === 'SHARED'}
						onclick={() => (splitScope = 'SHARED')}
					>
						Compartilhada
					</button>
					<button
						type="button"
						class="segmented__btn"
						class:segmented__btn--active={splitScope === 'PERSONAL'}
						onclick={() => (splitScope = 'PERSONAL')}
					>
						Pessoal
					</button>
				</div>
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
					class="input num input--lg"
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
						class="input num input--lg"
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
				class="input input--lg"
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
				class="input num input--lg"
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
			<DateInput size="lg" name="date" value={dateValue} required />
		</label>

		<label class="field">
			<span>Observações (opcional)</span>
			<input class="input input--lg" name="notes" type="text" bind:value={notesText} />
		</label>
	</div>

	{#if installmentPreview}
		<p class="muted installment-preview">{installmentPreview}</p>
	{/if}

	<div class="participants-box">
		<div class="participants-head">
			<span class="participants-title">
				{kind === 'CASH_INFLOW' ? 'Crédito dividido entre' : 'Quem paga'}
				<span class="muted">({selectedCount} selecionado(s))</span>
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
