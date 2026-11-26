<script lang="ts">
	import { enhance } from '$app/forms';
	import DateInput from '#lib/components/DateInput.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import {
		defaultTaxRegimeForRfType,
		INDEXER_LABELS,
		RF_TYPE_LABELS,
		RF_TYPE_OPTIONS,
		SUPPORTED_CURVE_INDEXERS,
		type SupportedCurveIndexer,
		TAX_REGIME_LABELS
	} from '#lib/finance/labels';
	import type { RfType, TaxRegime } from '#lib/server/db/schema';

	export interface FixedIncomeAssetFormInitial {
		name: string;
		ticker: string | null;
		brokerId: number | null;
		rfType: RfType | null;
		taxRegime: TaxRegime;
		issuer: string | null;
		notes: string | null;
		indexer: SupportedCurveIndexer;
		ratePercentInput: string;
		indexLagMonths: number;
		anniversaryDay: number | null;
		issueDate: string | null;
		maturityDate: string | null;
	}

	const {
		action,
		submitLabel,
		brokers,
		initial = null,
		error = null,
		success = null,
		onSuccess
	}: {
		action: string;
		submitLabel: string;
		brokers: ReadonlyArray<{ id: number; name: string }>;
		initial?: FixedIncomeAssetFormInitial | null;
		error?: string | null;
		success?: string | null;
		onSuccess?: () => void;
	} = $props();

	let rfType = $derived<RfType>(initial?.rfType ?? 'CRA');
	let indexer = $derived<SupportedCurveIndexer>(initial?.indexer ?? 'IPCA_PLUS');
	let taxRegime = $derived<TaxRegime>(initial?.taxRegime ?? defaultTaxRegimeForRfType('CRA'));
	let anniversaryDay = $derived<string>(
		initial?.anniversaryDay !== null && initial?.anniversaryDay !== undefined
			? String(initial.anniversaryDay)
			: ''
	);
	let indexLagMonths = $derived<number>(initial?.indexLagMonths ?? 0);

	const RATE_LABEL_BY_INDEXER: Record<SupportedCurveIndexer, string> = {
		CDI_PCT: 'Taxa (% do CDI)',
		CDI_PLUS: 'Spread (% a.a.)',
		SELIC_PLUS: 'Spread (% a.a.)',
		IPCA_PLUS: 'Spread real (% a.a.)',
		PRE: 'Taxa prefixada (% a.a.)'
	};

	const RATE_PLACEHOLDER_BY_INDEXER: Record<SupportedCurveIndexer, string> = {
		CDI_PCT: 'Ex: 110',
		CDI_PLUS: 'Ex: 2,00',
		SELIC_PLUS: 'Ex: 0,15',
		IPCA_PLUS: 'Ex: 6,50',
		PRE: 'Ex: 12,50'
	};

	const rateLabel = $derived(RATE_LABEL_BY_INDEXER[indexer]);
	const ratePlaceholder = $derived(RATE_PLACEHOLDER_BY_INDEXER[indexer]);

	/**
	 * Update default tax regime whenever the Renda Fixa type changes.
	 */
	function handleRfTypeChange(nextType: RfType) {
		rfType = nextType;
		taxRegime = defaultTaxRegimeForRfType(nextType);
	}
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
	<div class="form-grid">
		<label class="field span-2">
			<span>Nome do ativo *</span>
			<input
				class="input"
				name="name"
				type="text"
				value={initial?.name ?? ''}
				placeholder="Ex: CRA JBS 2030 ou Tesouro IPCA+ 2035"
				required
			/>
		</label>

		<label class="field">
			<span>Tipo *</span>
			<select
				class="input"
				name="rfType"
				value={rfType}
				onchange={(e) => {
					handleRfTypeChange(e.currentTarget.value as RfType);
				}}
			>
				{#each RF_TYPE_OPTIONS as typeOption (typeOption)}
					<option value={typeOption}>{RF_TYPE_LABELS[typeOption]}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			<span>Indexador *</span>
			<select class="input" name="indexer" bind:value={indexer}>
				{#each SUPPORTED_CURVE_INDEXERS as idxOption (idxOption)}
					<option value={idxOption}>{INDEXER_LABELS[idxOption]}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			<span>{rateLabel} *</span>
			<input
				class="input num"
				name="ratePercent"
				type="text"
				inputmode="decimal"
				value={initial?.ratePercentInput ?? ''}
				placeholder={ratePlaceholder}
				required
			/>
		</label>

		<label class="field">
			<span>Regime tributário</span>
			<select class="input" name="taxRegime" bind:value={taxRegime}>
				<option value="EXEMPT">{TAX_REGIME_LABELS.EXEMPT}</option>
				<option value="REGRESSIVE_RF">{TAX_REGIME_LABELS.REGRESSIVE_RF}</option>
			</select>
		</label>

		{#if indexer === 'IPCA_PLUS'}
			<label class="field">
				<span>
					Dia de aniversário (1-31)
					<HelpTooltip label="Como funciona o dia de aniversário">
						Dia do mês em que vira o ciclo do IPCA para esse título. Preencha caso o contrato do
						título declare um dia incomum.
						<br /><br />
						Deixe vazio para inferir automaticamente (recomendado).
					</HelpTooltip>
				</span>
				<input
					class="input num"
					name="anniversaryDay"
					type="number"
					min="1"
					max="31"
					placeholder="Automático (opcional)"
					bind:value={anniversaryDay}
				/>
			</label>

			<label class="field">
				<span>
					Defasagem IPCA (meses)
					<HelpTooltip label="Como funciona a defasagem de IPCA">
						Quantos meses voltar ao consultar o IPCA do período.<br />
						Tesouro: Sempre 0.<br />
						CDB/LCx: 0 ou 1.<br />
						CRx/Debênture: Geralmente 0, mas pode ser 1 ou 2 (vide contrato).
					</HelpTooltip>
				</span>
				<input
					class="input num"
					name="indexLagMonths"
					type="number"
					min="0"
					max="6"
					bind:value={indexLagMonths}
				/>
			</label>
		{/if}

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

		<label class="field">
			<span>Código / Ticker (opcional)</span>
			<input
				class="input"
				name="ticker"
				type="text"
				value={initial?.ticker ?? ''}
				placeholder="Ex: CRA02300..."
			/>
		</label>

		<label class="field">
			<span>Emissor (opcional)</span>
			<input
				class="input"
				name="issuer"
				type="text"
				value={initial?.issuer ?? ''}
				placeholder="Ex: JBS, Tesouro Nacional"
			/>
		</label>

		<label class="field">
			<span>Data de emissão (opcional)</span>
			<DateInput name="issueDate" value={initial?.issueDate ?? ''} />
		</label>

		<label class="field">
			<span>Vencimento (opcional)</span>
			<DateInput name="maturityDate" value={initial?.maturityDate ?? ''} />
		</label>

		<label class="field span-2">
			<span>Observações (opcional)</span>
			<input
				class="input"
				name="notes"
				type="text"
				value={initial?.notes ?? ''}
				placeholder="Ex: Juros semestrais em maio/novembro"
			/>
		</label>
	</div>

	<div class="form-actions">
		<button class="btn btn--filled" type="submit">{submitLabel}</button>
	</div>
</form>

<style>
	.form-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
		gap: 0.85rem;
		margin-bottom: 1rem;
	}

	.span-2 {
		grid-column: span 2;
	}

	.form-actions {
		display: flex;
		justify-content: flex-start;
	}

	@media (max-width: 640px) {
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
