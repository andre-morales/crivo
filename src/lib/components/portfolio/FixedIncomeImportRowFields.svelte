<script lang="ts">
	import {
		type ComputedFieldDiff,
		type ComputedRowDiff,
		type FixedIncomeImportAssetOption,
		IMPORT_FIELD_KEYS,
		type ImportFieldKey,
		type ImportRowDraft
	} from '#lib/ai/fixed-income-import-diff';
	import ImportDiffField from '#lib/components/import-review/ImportDiffField.svelte';
	import type { ImportFieldState } from '#lib/components/import-review/types';
	import Combobox, { type ComboboxOption } from '#lib/components/ui/Combobox.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { RF_TYPES } from '#lib/finance/interfaces';
	import { INDEXER_LABELS, RF_TYPE_LABELS, SUPPORTED_CURVE_INDEXERS } from '#lib/finance/labels';

	interface Props {
		row: ImportRowDraft;
		diff: ComputedRowDiff;
		targetAsset: FixedIncomeImportAssetOption | null;
		targetOptions: readonly ComboboxOption[];
		selectedBrokerName: string | null;
		mode: 'new' | 'changed' | 'unchanged';
		disabled?: boolean;
		onTargetChange?: (nextValue: string) => void;
		onFieldChange: (key: ImportFieldKey, nextValue: string) => void;
	}

	const {
		row,
		diff,
		targetAsset,
		targetOptions,
		selectedBrokerName,
		mode,
		disabled = false,
		onTargetChange,
		onFieldChange
	}: Props = $props();

	const fieldKeys = $derived.by<readonly ImportFieldKey[]>(() => {
		if (mode === 'new') return IMPORT_FIELD_KEYS;
		if (mode === 'changed') return diff.changedKeys;
		return diff.unchangedKeys;
	});

	function resolveInputPlaceholder(key: ImportFieldKey): string {
		if (key === 'marketValue') {
			return targetAsset ? 'Manter curva' : 'Opcional';
		}
		if (key === 'ratePercent') {
			return 'Ex.: 110';
		}
		return '—';
	}

	function resolveFieldState(field: ComputedFieldDiff): ImportFieldState {
		if (field.policy === 'new') return 'new';
		if (field.policy === 'locked-populated' || field.policy === 'locked-lot-history') {
			return 'locked';
		}
		return field.activeSource;
	}

	function isFieldDisabled(field: ComputedFieldDiff): boolean {
		return disabled || field.policy === 'locked-populated' || field.policy === 'locked-lot-history';
	}
</script>

{#if mode !== 'unchanged' && onTargetChange}
	<div class="target-bar">
		<span class="target-label">Vínculo</span>
		<div class="target-combo">
			<Combobox
				displayLabel
				options={targetOptions}
				value={row.targetValue}
				{disabled}
				placeholder="Buscar ativo ou Novo..."
				emptyMessage="Nenhum ativo encontrado."
				onChange={(nextValue: string) => {
					onTargetChange(nextValue);
				}}
			/>
		</div>

		{#if targetAsset !== null && row.matchReasons.length > 0 && row.suggestedAssetId === targetAsset.id}
			<span class="match-hint muted">
				Critérios
				<HelpTooltip>
					{row.matchReasons.join(' · ')}
				</HelpTooltip>
			</span>
		{/if}

		{#if diff.willFillBroker && selectedBrokerName}
			<span class="badge badge--warning">+ Corretora: {selectedBrokerName}</span>
		{/if}
	</div>
{/if}

{#if fieldKeys.length === 0 && mode === 'changed'}
	<p class="no-diffs muted">
		{#if diff.willFillBroker && selectedBrokerName}
			Nenhuma divergência nos campos do ativo — apenas a corretora em branco será preenchida com
			<strong>{selectedBrokerName}</strong>.
		{:else}
			Nenhuma divergência encontrada entre o extrato e o ativo atual.
		{/if}
	</p>
{:else if fieldKeys.length > 0}
	<div class="fields-grid">
		{#each fieldKeys as key (key)}
			{const field = $derived(diff.fields[key])}
			{const state = $derived(resolveFieldState(field))}
			{const locked = $derived(isFieldDisabled(field))}
			{const isMultiLotDisplay = $derived(
				field.policy === 'locked-lot-history' &&
					targetAsset !== null &&
					targetAsset.buyLotCount >= 2
			)}

			{#if field.policy === 'locked-populated' || field.policy === 'locked-lot-history'}
				<ImportDiffField label={field.label} {state} span2={key === 'name'} disabled={locked}>
					{#snippet tooltip()}
						{#if field.policy === 'locked-populated'}
							Campo já preenchido no ativo existente — mantido sem alteração para evitar sobrescrita
							acidental.
						{:else if targetAsset && targetAsset.buyLotCount >= 2}
							Este ativo possui {targetAsset.buyLotCount} lotes de compra. Edite os lançamentos manualmente
							na página do ativo para preservar o histórico FIFO.
						{:else}
							Este ativo possui resgates, vencimentos ou amortizações registrados. Edite a compra
							manualmente na página do ativo para preservar o cálculo de ganhos.
						{/if}
					{/snippet}

					{#if isMultiLotDisplay && targetAsset}
						<input
							class="input input--sm"
							type="text"
							disabled
							value="{targetAsset.buyLotCount} lotes"
						/>
					{:else if key === 'rfType'}
						<select class="input input--sm" disabled value={row.values.rfType}>
							{#each RF_TYPES as typeOpt (typeOpt)}
								<option value={typeOpt}>{RF_TYPE_LABELS[typeOpt]}</option>
							{/each}
						</select>
					{:else if key === 'indexer'}
						<select class="input input--sm" disabled value={row.values.indexer}>
							{#each SUPPORTED_CURVE_INDEXERS as idxOpt (idxOpt)}
								<option value={idxOpt}>{INDEXER_LABELS[idxOpt]}</option>
							{/each}
						</select>
					{:else if key === 'buyDate' || key === 'maturityDate'}
						<DateInput size="sm" value={row.values[key]} disabled />
					{:else}
						<input
							class={[
								'input input--sm',
								{
									mono: key === 'ticker',
									num: key === 'ratePercent' || key === 'investedAmount' || key === 'marketValue'
								}
							]}
							type="text"
							disabled
							value={row.values[key]}
						/>
					{/if}
				</ImportDiffField>
			{:else}
				<ImportDiffField
					label={field.label}
					{state}
					hasDiff={field.hasDiff}
					dbDisplay={field.dbDisplay}
					dbMetaNote={field.dbMetaNote}
					aiDisplay={field.aiDisplay}
					span2={key === 'name'}
					disabled={locked}
					onSelectKeep={() => {
						onFieldChange(key, field.dbInputValue);
					}}
					onSelectAi={() => {
						onFieldChange(key, field.aiInputValue);
					}}
				>
					{#if key === 'rfType'}
						<select
							class="input input--sm"
							disabled={locked}
							value={row.values.rfType}
							onchange={(e) => {
								onFieldChange('rfType', e.currentTarget.value);
							}}
						>
							{#each RF_TYPES as typeOpt (typeOpt)}
								<option value={typeOpt}>{RF_TYPE_LABELS[typeOpt]}</option>
							{/each}
						</select>
					{:else if key === 'indexer'}
						<select
							class="input input--sm"
							disabled={locked}
							value={row.values.indexer}
							onchange={(e) => {
								onFieldChange('indexer', e.currentTarget.value);
							}}
						>
							{#each SUPPORTED_CURVE_INDEXERS as idxOpt (idxOpt)}
								<option value={idxOpt}>{INDEXER_LABELS[idxOpt]}</option>
							{/each}
						</select>
					{:else if key === 'buyDate' || key === 'maturityDate'}
						<DateInput
							size="sm"
							value={row.values[key]}
							disabled={locked}
							onChange={(nextIso: string) => {
								onFieldChange(key, nextIso);
							}}
						/>
					{:else}
						<input
							class={[
								'input input--sm',
								{
									mono: key === 'ticker',
									num: key === 'ratePercent' || key === 'investedAmount' || key === 'marketValue'
								}
							]}
							type="text"
							inputmode={key === 'ratePercent' || key === 'investedAmount' || key === 'marketValue'
								? 'decimal'
								: undefined}
							placeholder={resolveInputPlaceholder(key)}
							disabled={locked}
							value={row.values[key]}
							oninput={(e) => {
								onFieldChange(key, e.currentTarget.value);
							}}
						/>
					{/if}
				</ImportDiffField>
			{/if}
		{/each}
	</div>
{/if}

<style lang="scss">
	@use 'tokens' as *;

	.target-bar {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
		padding-bottom: 0.55rem;
		border-bottom: 1px solid $surface-muted;
	}

	.target-label {
		font-size: 0.78rem;
		font-weight: 600;
		color: $text-muted;
	}

	.target-combo {
		flex: 1 1 260px;
		max-width: 440px;
		min-width: 200px;
	}

	.match-hint {
		display: inline-flex;
		align-items: center;
		font-size: 0.78rem;
	}

	.no-diffs {
		margin: 0;
		font-size: 0.82rem;
	}

	.fields-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.7rem 0.85rem;
		align-items: start;
	}

	@media (max-width: 760px) {
		.fields-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 520px) {
		.fields-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
