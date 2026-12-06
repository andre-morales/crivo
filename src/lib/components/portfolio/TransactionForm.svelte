<script lang="ts">
	import { enhance } from '$app/forms';
	import Callout from '#lib/components/ui/Callout.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { decimalSign, formatQuantity, HUNDRED } from '#lib/finance/decimal';
	import type { AssetClass, TransactionType } from '#lib/finance/interfaces';
	import { TRANSACTION_TYPE_LABELS, TRANSACTION_TYPES_BY_ASSET_CLASS } from '#lib/finance/labels';
	import type { TransactionRow } from '#lib/server/portfolio/loader';

	const {
		action,
		submitLabel,
		defaultDate,
		assetClass = 'RENDA_FIXA',
		assets = null,
		initial = null,
		error = null,
		success = null,
		onCancel,
		onSuccess
	}: {
		action: string;
		submitLabel: string;
		defaultDate: string;
		assetClass?: AssetClass;
		assets?: ReadonlyArray<{ id: number; name: string; assetClass: AssetClass }> | null;
		initial?: TransactionRow | null;
		error?: string | null;
		success?: string | null;
		onCancel?: () => void;
		onSuccess?: () => void;
	} = $props();

	let selectedAssetId = $derived<number>(
		initial?.assetId ?? (assets && assets.length > 0 ? assets[0].id : 0)
	);

	const activeAssetClass = $derived.by<AssetClass>(() => {
		if (initial?.assetClass) return initial.assetClass;
		if (assets && assets.length > 0) {
			const match = assets.find((a) => a.id === selectedAssetId);
			if (match) return match.assetClass;
		}
		return assetClass;
	});

	const allowedTypes = $derived(TRANSACTION_TYPES_BY_ASSET_CLASS[activeAssetClass]);

	let txType = $derived<TransactionType>(initial?.type ?? allowedTypes[0]);

	$effect(() => {
		if (!allowedTypes.includes(txType)) {
			txType = allowedTypes[0];
		}
	});

	const isSplit = $derived(txType === 'SPLIT');
	const isComeCotas = $derived(txType === 'COME_COTAS');
	const showQuantityFields = $derived(
		txType === 'BUY' || txType === 'SELL' || txType === 'MATURITY'
	);
	const showTaxField = $derived(txType !== 'BUY' && !isSplit && !isComeCotas);
	const showFeeField = $derived(!isSplit && !isComeCotas);
	const showContractedRateField = $derived(activeAssetClass === 'RENDA_FIXA' && txType === 'BUY');
	const quantityRequired = $derived(txType === 'BUY' || txType === 'SELL');
	const defaultQuantity = $derived.by(() => {
		if (initial) {
			return initial.quantity ? formatQuantity(initial.quantity) : '';
		}
		return quantityRequired ? '1' : '';
	});
</script>

{#if error}
	<Callout variant="error">{error}</Callout>
{/if}
{#if success}
	<Callout variant="success">{success}</Callout>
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
				<select class="input input--lg" name="assetId" bind:value={selectedAssetId} required>
					{#each assets as asset (asset.id)}
						<option value={asset.id}>{asset.name}</option>
					{/each}
				</select>
			</label>
		{/if}

		<label class="field">
			<span>Tipo *</span>
			<select class="input input--lg" name="type" bind:value={txType}>
				{#each allowedTypes as typeOpt (typeOpt)}
					<option value={typeOpt}>{TRANSACTION_TYPE_LABELS[typeOpt]}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			<span>Data *</span>
			<DateInput size="lg" name="date" value={initial?.date ?? defaultDate} required />
		</label>

		{#if isSplit}
			<label class="field">
				<span>
					Fator de desdobramento *
					<HelpTooltip>
						Informe o multiplicador sobre a quantidade atual:<br />
						• Desdobramento 10:1 → informe <strong>10</strong><br />
						• Grupamento 1:10 → informe <strong>0,1</strong>
					</HelpTooltip>
				</span>
				<input
					class="input num input--lg"
					name="splitRatio"
					type="text"
					inputmode="decimal"
					value={initial?.splitRatio ? formatQuantity(initial.splitRatio) : ''}
					placeholder="Ex: 10 ou 0,1"
					required
				/>
			</label>
		{:else if isComeCotas}
			<label class="field">
				<span>
					Cotas deduzidas *
					<HelpTooltip>
						Reduz a quantidade de cotas em ordem FIFO preservando o custo investido e credita o IR
						já recolhido para abater no resgate futuro.
					</HelpTooltip>
				</span>
				<input
					class="input num input--lg"
					name="quantity"
					type="text"
					inputmode="decimal"
					value={initial?.quantity ? formatQuantity(initial.quantity) : ''}
					placeholder="Ex: 12,45"
					required
				/>
			</label>

			<label class="field">
				<span>IR pago via come-cotas (R$) *</span>
				<input
					class="input num input--lg"
					name="taxAmount"
					type="text"
					inputmode="decimal"
					value={initial && decimalSign(initial.taxAmount) !== 0
						? formatQuantity(initial.taxAmount)
						: ''}
					placeholder="Ex: 150,00"
					required
				/>
			</label>
		{:else}
			{#if showQuantityFields}
				<label class="field">
					<span>Quantidade {quantityRequired ? '*' : '(vazio = tudo)'}</span>
					<input
						class="input num input--lg"
						name="quantity"
						type="text"
						inputmode="decimal"
						value={defaultQuantity}
						placeholder="Ex: 100"
						required={quantityRequired}
					/>
				</label>

				<label class="field">
					<span>{activeAssetClass === 'RENDA_FIXA' ? 'PU / Preço Unitário' : 'Cotação (R$)'}</span>
					<input
						class="input num input--lg"
						name="unitPrice"
						type="text"
						inputmode="decimal"
						value={initial?.unitPrice ? formatQuantity(initial.unitPrice) : ''}
						placeholder={activeAssetClass === 'RENDA_FIXA' ? 'Ex: 1024,5132' : 'Ex: 155,40'}
					/>
				</label>
			{/if}

			<label class="field">
				<span>Valor Bruto (R$) {showQuantityFields ? '' : '*'}</span>
				<input
					class="input num input--lg"
					name="grossAmount"
					type="text"
					inputmode="decimal"
					value={initial ? formatQuantity(initial.grossAmount) : ''}
					placeholder="Ex: 10000,00"
					required={!showQuantityFields}
				/>
			</label>

			{#if showTaxField}
				<label class="field">
					<span>IR Retido (R$)</span>
					<input
						class="input num input--lg"
						name="taxAmount"
						type="text"
						inputmode="decimal"
						value={initial && decimalSign(initial.taxAmount) !== 0
							? formatQuantity(initial.taxAmount)
							: ''}
						placeholder="0,00"
					/>
				</label>
			{/if}

			{#if showFeeField}
				<label class="field">
					<span>Taxas / Corretagem (R$)</span>
					<input
						class="input num input--lg"
						name="feeAmount"
						type="text"
						inputmode="decimal"
						value={initial && decimalSign(initial.feeAmount) !== 0
							? formatQuantity(initial.feeAmount)
							: ''}
						placeholder="0,00"
					/>
				</label>
			{/if}

			{#if showContractedRateField}
				<label class="field">
					<span>Taxa do lote % (opcional)</span>
					<input
						class="input num input--lg"
						name="contractedRatePercent"
						type="text"
						inputmode="decimal"
						value={initial?.contractedRate
							? formatQuantity(initial.contractedRate.times(HUNDRED))
							: ''}
						placeholder="Sobrescreve taxa padrão"
					/>
				</label>
			{/if}
		{/if}

		<label class="field span-2">
			<span>Observações (opcional)</span>
			<input
				class="input input--lg"
				name="notes"
				type="text"
				value={initial?.notes ?? ''}
				placeholder="Ex: Provento mensal / ajuste"
			/>
		</label>
	</div>

	<div class="actions">
		<button class="btn btn--filled btn--lg" type="submit">{submitLabel}</button>
		{#if onCancel}
			<button class="btn btn--outlined btn--lg" type="button" onclick={onCancel}>Cancelar</button>
		{/if}
	</div>
</form>

<style>
	.form-grid {
		grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
		gap: 0.75rem;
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
	}
</style>
