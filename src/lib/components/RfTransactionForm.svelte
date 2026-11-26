<script lang="ts">
	import { enhance } from '$app/forms';
	import DateInput from '#lib/components/DateInput.svelte';
	import {
		RF_TRANSACTION_TYPES,
		TRANSACTION_TYPE_LABELS,
		type RfTransactionType
	} from '#lib/finance/labels';
	import type { SerializedTransactionRow } from '#lib/server/portfolio/fixed-income';

	let {
		action,
		submitLabel,
		brokers,
		defaultDate,
		assets = null,
		initial = null,
		error = null,
		success = null,
		onCancel,
		onSuccess
	}: {
		action: string;
		submitLabel: string;
		brokers: ReadonlyArray<{ id: number; name: string }>;
		defaultDate: string;
		assets?: ReadonlyArray<{ id: number; name: string }> | null;
		initial?: SerializedTransactionRow | null;
		error?: string | null;
		success?: string | null;
		onCancel?: () => void;
		onSuccess?: () => void;
	} = $props();

	let txType = $derived<RfTransactionType>(
		(initial?.type as RfTransactionType | undefined) ?? 'BUY'
	);

	let showQuantityFields = $derived(txType === 'BUY' || txType === 'SELL' || txType === 'MATURITY');
	let showTaxField = $derived(txType !== 'BUY');
	let showContractedRateField = $derived(txType === 'BUY');
	let quantityRequired = $derived(txType === 'BUY' || txType === 'SELL');
</script>

{#if error}
	<p class="alert alert--error">{error}</p>
{/if}
{#if success}
	<p class="alert alert--success">{success}</p>
{/if}

<form
	method="POST"
	{action}
	use:enhance={() => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success' && onSuccess) {
				onSuccess();
			}
		};
	}}
>
	{#if initial}
		<input type="hidden" name="id" value={initial.id} />
		<input type="hidden" name="assetId" value={initial.assetId} />
	{/if}

	<div class="form-grid">
		{#if assets && !initial}
			<label class="field span-2">
				<span>Ativo *</span>
				<select class="input" name="assetId" required>
					{#each assets as asset (asset.id)}
						<option value={asset.id}>{asset.name}</option>
					{/each}
				</select>
			</label>
		{/if}

		<label class="field">
			<span>Tipo *</span>
			<select class="input" name="type" bind:value={txType}>
				{#each RF_TRANSACTION_TYPES as typeOpt (typeOpt)}
					<option value={typeOpt}>{TRANSACTION_TYPE_LABELS[typeOpt]}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			<span>Data *</span>
			<DateInput name="date" value={initial?.date ?? defaultDate} required />
		</label>

		<label class="field">
			<span>Corretora (opcional)</span>
			<select
				class="input"
				name="brokerId"
				value={initial?.brokerId ? String(initial.brokerId) : ''}
			>
				<option value="">Sem corretora</option>
				{#each brokers as broker (broker.id)}
					<option value={String(broker.id)}>{broker.name}</option>
				{/each}
			</select>
		</label>

		{#if showQuantityFields}
			<label class="field">
				<span>Quantidade {quantityRequired ? '*' : '(vazio = tudo)'}</span>
				<input
					class="input num"
					name="quantity"
					type="text"
					inputmode="decimal"
					value={initial?.quantity ?? ''}
					placeholder="Ex: 10"
					required={quantityRequired}
				/>
			</label>

			<label class="field">
				<span>PU / Preço Unitário</span>
				<input
					class="input num"
					name="unitPrice"
					type="text"
					inputmode="decimal"
					value={initial?.unitPriceInput ?? ''}
					placeholder="Ex: 1024,5132"
				/>
			</label>
		{/if}

		<label class="field">
			<span>Valor Bruto (R$) {showQuantityFields ? '' : '*'}</span>
			<input
				class="input num"
				name="grossAmount"
				type="text"
				inputmode="decimal"
				value={initial?.grossAmountInput ?? ''}
				placeholder="Ex: 10000,00"
				required={!showQuantityFields}
			/>
		</label>

		{#if showTaxField}
			<label class="field">
				<span>IR Retido (R$)</span>
				<input
					class="input num"
					name="taxAmount"
					type="text"
					inputmode="decimal"
					value={initial && initial.taxAmountInput !== '0' ? initial.taxAmountInput : ''}
					placeholder="0,00"
				/>
			</label>
		{/if}

		<label class="field">
			<span>Taxas / Corretagem (R$)</span>
			<input
				class="input num"
				name="feeAmount"
				type="text"
				inputmode="decimal"
				value={initial && initial.feeAmountInput !== '0' ? initial.feeAmountInput : ''}
				placeholder="0,00"
			/>
		</label>

		{#if showContractedRateField}
			<label class="field">
				<span>Taxa do lote % (opcional)</span>
				<input
					class="input num"
					name="contractedRatePercent"
					type="text"
					inputmode="decimal"
					value={initial?.contractedRatePercentInput ?? ''}
					placeholder="Sobrescreve taxa padrão"
				/>
			</label>
		{/if}

		<label class="field span-2">
			<span>Observações (opcional)</span>
			<input
				class="input"
				name="notes"
				type="text"
				value={initial?.notes ?? ''}
				placeholder="Ex: Cupom semestral"
			/>
		</label>
	</div>

	<div class="actions">
		<button class="btn btn--filled" type="submit">{submitLabel}</button>
		{#if onCancel}
			<button class="btn btn--outlined" type="button" onclick={onCancel}>Cancelar</button>
		{/if}
	</div>
</form>

<style>
	.form-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.span-2 {
		grid-column: span 2;
	}

	.actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	@media (max-width: 560px) {
		.form-grid {
			grid-template-columns: 1fr;
		}
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
