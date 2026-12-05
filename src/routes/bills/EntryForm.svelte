<script lang="ts">
	import { enhance } from '$app/forms';
	import { BILL_ENTRY_KIND_OPTIONS } from '#lib/bills/labels';
	import {
		ALLOWED_PAYMENT_METHOD_KINDS,
		type BillEntryKind,
		type BillSplitScope
	} from '#lib/bills/types';
	import {
		addMonths,
		formatYearMonth,
		suggestReferenceMonth,
		toYearMonth,
		type YearMonth
	} from '#lib/bills/year-month';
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

	let kind = $derived<BillEntryKind>(initialEntry?.kind ?? 'CARD_EXPENSE');
	let splitScope = $derived<BillSplitScope>(initialEntry?.splitScope ?? 'SHARED');
	let selectedMethodId = $derived(
		initialEntry?.paymentMethodId ? String(initialEntry.paymentMethodId) : ''
	);
	let paidByMemberId = $derived(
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

	const suggestedFirstMonth = $derived.by(() => {
		try {
			return suggestReferenceMonth(toIsoDate(dateValue), selectedMethod?.closingDay ?? null);
		} catch {
			return referenceMonth;
		}
	});

	const effectiveFirstMonth = $derived(firstMonthOverride ?? suggestedFirstMonth);

	const installmentPreview = $derived.by(() => {
		if (initialEntry || kind !== 'CARD_EXPENSE' || installmentCount <= 1) {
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

	const allowedKinds = $derived(ALLOWED_PAYMENT_METHOD_KINDS[kind]);

	const availableMethods = $derived(
		paymentMethods.filter((method) => allowedKinds.includes(method.kind))
	);

	const selectedMethod = $derived(
		availableMethods.find((method) => String(method.id) === selectedMethodId) ??
			(availableMethods.length > 0 ? availableMethods[0] : null)
	);

	const effectiveMethodId = $derived(selectedMethod ? String(selectedMethod.id) : '');

	const lockPayerToMethodOwner = $derived(
		kind !== 'DIRECT_EXPENSE' && kind !== 'CASH_INFLOW' && selectedMethod !== null
	);

	const missingRequiredMethod = $derived(kind !== 'CASH_INFLOW' && availableMethods.length === 0);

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
	 * Switch entry kind and sync payment method + payer to the first compatible option.
	 */
	function handleKindChange(event: Event): void {
		const nextKind = (event.currentTarget as HTMLSelectElement).value as BillEntryKind;
		kind = nextKind;
		const nextAllowed = ALLOWED_PAYMENT_METHOD_KINDS[nextKind];
		const firstCompatible = paymentMethods.find((item) => nextAllowed.includes(item.kind)) ?? null;
		selectedMethodId = firstCompatible ? String(firstCompatible.id) : '';
		if (firstCompatible) {
			paidByMemberId = firstCompatible.ownerMemberId;
		}
		if (nextKind !== 'CARD_EXPENSE') {
			installmentCount = 1;
			firstMonthOverride = null;
		}
	}

	/**
	 * Auto-select the payment method's owner as payer when choosing a payment method.
	 */
	function handleMethodChange(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value;
		selectedMethodId = value;
		if (!value) {
			return;
		}
		const method = paymentMethods.find((item) => item.id === Number(value));
		if (method) {
			paidByMemberId = method.ownerMemberId;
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
	 * Mark the purchase as personal to a single member (keeping current single selection or payer).
	 */
	function selectPersonalOnly(): void {
		const currentlySelected = members.filter((member) => selectedMap[member.id]);
		const targetMemberId =
			lockPayerToMethodOwner && currentlySelected.length === 1
				? currentlySelected[0].id
				: (selectedMethod?.ownerMemberId ?? paidByMemberId);

		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = member.id === targetMemberId;
		}
		selectedMap = next;
		if (kind !== 'CASH_INFLOW') {
			splitScope = 'PERSONAL';
		}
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
	<input type="hidden" name="splitScope" value={effectiveScope} />
	<input type="hidden" name="participantsJson" value={participantsJson} />

	<div class="form-grid">
		<label class="field">
			<span>
				Tipo
				<HelpTooltip>
					<strong>Conta:</strong> Conta fixa ou eventual da casa vinculada ao meio escolhido e
					dividida entre os participantes regularmente.
					<br />
					<br />
					<strong>Cartão:</strong> Entra na fatura do cartão selecionado e é dividido entre os
					participantes escolhidos (sem gerar abate ao titular).
					<br />
					<br />
					<strong>Direto:</strong> Gasto já pago diretamente (ex.: VR/VA ou Pix pessoal): entra no
					rateio e gera abate automático no saldo de quem pagou.
					<br />
					<br />
					<strong>Reembolso:</strong> Valor recebido em nome da família (ex.: reembolso de convênio):
					reduz a parte compartilhada dos participantes e entra no caixa de quem recebeu.
				</HelpTooltip>
			</span>
			<select class="input" name="kind" value={kind} onchange={handleKindChange} required>
				{#each BILL_ENTRY_KIND_OPTIONS as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		</label>

		{#if kind === 'CASH_INFLOW'}
			<input type="hidden" name="paymentMethodId" value="" />
		{:else}
			<label class="field">
				<span>
					Meio de pagamento
					<HelpTooltip>
						Filtrado pelo tipo de lançamento. Em <strong>Cartão</strong> e
						<strong>Conta da casa</strong>, atua como destino/fatura a quitar no Acerto Final (sem
						gerar abate ao titular). Em <strong>Direto / VR / VA</strong>, identifica a origem do
						gasto que gera abate para quem pagou.
					</HelpTooltip>
				</span>
				{#if missingRequiredMethod}
					<p class="muted method-empty">
						Nenhum meio compatível cadastrado.
						<a href="/bills/settings" class="inline-link">Cadastrar →</a>
					</p>
				{:else}
					<select
						class="input"
						name="paymentMethodId"
						value={effectiveMethodId}
						onchange={handleMethodChange}
						required
					>
						{#each availableMethods as method (method.id)}
							<option value={String(method.id)}>
								{method.name} ({method.ownerMemberName})
							</option>
						{/each}
					</select>
				{/if}
			</label>
		{/if}

		{#if lockPayerToMethodOwner && selectedMethod}
			<input type="hidden" name="paidByMemberId" value={selectedMethod.ownerMemberId} />
		{:else}
			<label class="field">
				<span>
					{#if kind === 'CASH_INFLOW'}
						Recebido por (entra em caixa)
					{:else if kind === 'DIRECT_EXPENSE'}
						Pago por (gera abate)
					{:else}
						Responsável pela conta
					{/if}
				</span>
				<select class="input" name="paidByMemberId" bind:value={paidByMemberId} required>
					{#each members as member (member.id)}
						<option value={member.id}>{member.name}</option>
					{/each}
				</select>
			</label>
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

		{#if !initialEntry && kind === 'CARD_EXPENSE'}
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
					<span>1ª fatura (mês)</span>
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

			{#if installmentPreview}
				<p class="muted installment-preview">{installmentPreview}</p>
			{/if}
		{/if}
	</div>

	<div class="participants-box">
		<div class="participants-head">
			<span class="participants-title">
				{kind === 'CASH_INFLOW' ? 'Crédito dividido entre' : 'Quem paga'}
				<span class="muted">({selectedCount} selecionado(s))</span>
			</span>

			<div class="participants-presets">
				<button type="button" class="pill pill--sm" onclick={selectAllMembers}>Todos</button>
				{#if kind !== 'CASH_INFLOW'}
					<button type="button" class="pill pill--sm" onclick={selectPersonalOnly}>Pessoal</button>
				{/if}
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
		<button class="btn btn--filled" type="submit" disabled={missingRequiredMethod}>
			{submitLabel}
		</button>
	</div>
</form>

<style>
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
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface-muted);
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
		padding: 0.28rem 0.45rem;
		font-size: 0.82rem;
	}

	.entry-form__footer {
		display: flex;
		justify-content: flex-start;
	}

	.method-empty {
		margin: 0.25rem 0 0;
		font-size: 0.84rem;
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
