<script lang="ts">
	import type Decimal from 'decimal.js';
	import { enhance } from '$app/forms';
	import type { YearMonth } from '#lib/bills/year-month';
	import Money from '#lib/components/format/Money.svelte';
	import { d, HUNDRED, roundMoney, ZERO } from '#lib/finance/decimal';
	import type { CycleMemberRow } from '#lib/server/bills/cycles';

	interface Props {
		cycleId: number;
		referenceMonth: YearMonth;
		cycleMembers: CycleMemberRow[];
		isClosed: boolean;
		onSaved?: () => void;
		onCancel?: () => void;
	}

	interface MemberEditPatch {
		participates?: boolean;
		incomeText?: string;
		capText?: string;
	}

	const { cycleId, referenceMonth, cycleMembers, isClosed, onSaved, onCancel }: Props = $props();

	let edits = $state<Record<number, MemberEditPatch | undefined>>({});

	const rows = $derived(
		cycleMembers.map((member) => {
			const patch = edits[member.memberId];
			const participates = patch?.participates ?? member.participates;
			const incomeText =
				patch?.incomeText ??
				(member.income !== null ? member.income.toFixed(2).replace('.', ',') : '');
			const capText =
				patch?.capText ??
				(member.incomeCapPercent !== null
					? member.incomeCapPercent.times(HUNDRED).toDecimalPlaces(2).toFixed().replace('.', ',')
					: '');
			return {
				memberId: member.memberId,
				memberName: member.memberName,
				participates,
				incomeText,
				capText,
				limit: participates ? previewCapLimit(incomeText, capText) : null
			};
		})
	);

	const membersJson = $derived(
		JSON.stringify(
			rows.map((row) => ({
				memberId: row.memberId,
				income: row.incomeText.trim() === '' ? null : row.incomeText,
				incomeCapPercent: row.capText.trim() === '' ? null : row.capText,
				participates: row.participates
			}))
		)
	);

	/**
	 * Apply a field patch for a specific member row.
	 */
	function patchMember(memberId: number, patch: MemberEditPatch): void {
		edits = {
			...edits,
			[memberId]: {
				...edits[memberId],
				...patch
			}
		};
	}

	/**
	 * Compute a live preview of the BRL protective cap limit from edited input strings.
	 */
	function previewCapLimit(incomeText: string, capText: string): Decimal | null {
		const cleanIncome = incomeText.trim().replace(',', '.');
		const cleanCap = capText.trim().replace(',', '.');
		if (!cleanIncome || !cleanCap) {
			return null;
		}
		try {
			const income = d(cleanIncome);
			const cap = d(cleanCap);
			if (income.isNegative() || !cap.gt(ZERO) || cap.gt(HUNDRED)) {
				return null;
			}
			return roundMoney(income.times(cap.div(HUNDRED)));
		} catch {
			return null;
		}
	}
</script>

<form
	method="POST"
	action="?/saveCycleMembers&month={referenceMonth}"
	use:enhance={() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				edits = {};
				onSaved?.();
			}
		}}
	class="cycle-members-form"
>
	<input type="hidden" name="cycleId" value={cycleId} />
	<input type="hidden" name="membersJson" value={membersJson} />

	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Participante</th>
					<th>Ativo no ciclo</th>
					<th class="num-right">Renda no mês (R$)</th>
					<th class="num-right">Teto (%)</th>
					<th class="num-right">Limite calculado</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.memberId)}
					<tr>
						<td><strong>{row.memberName}</strong></td>
						<td>
							<label class="inline-check">
								<input
									type="checkbox"
									checked={row.participates}
									disabled={isClosed}
									onchange={(event) => {
										patchMember(row.memberId, {
											participates: event.currentTarget.checked
										});
									}}
								/>
								<span>{row.participates ? 'Participa' : 'Fora do teto'}</span>
							</label>
						</td>
						<td class="num-right">
							<input
								class="input num compact-input"
								type="text"
								inputmode="decimal"
								placeholder="Sem renda"
								value={row.incomeText}
								disabled={isClosed}
								oninput={(event) => {
									patchMember(row.memberId, {
										incomeText: event.currentTarget.value
									});
								}}
							/>
						</td>
						<td class="num-right">
							<input
								class="input num compact-input"
								type="text"
								inputmode="decimal"
								placeholder="Sem teto"
								value={row.capText}
								disabled={isClosed}
								oninput={(event) => {
									patchMember(row.memberId, {
										capText: event.currentTarget.value
									});
								}}
							/>
						</td>
						<td class="num num-right">
							{#if row.limit !== null}
								<Money value={row.limit} />
							{:else}
								<span class="muted">—</span>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	{#if !isClosed}
		<div class="actions">
			{#if onCancel}
				<button class="btn btn--outlined" type="button" onclick={onCancel}>Cancelar</button>
			{/if}
			<button class="btn btn--filled" type="submit">Salvar rendas e tetos</button>
		</div>
	{/if}
</form>

<style>
	.cycle-members-form {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.inline-check {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.86rem;
		cursor: pointer;
	}

	.compact-input {
		width: 130px;
		text-align: right;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
