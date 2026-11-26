<script lang="ts">
	import { enhance } from '$app/forms';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import {
		defaultAnniversaryDayForRfType,
		defaultIndexLagForIndexer,
		defaultTaxRegimeForRfType,
		INDEXER_LABELS,
		RF_TYPE_LABELS,
		RF_TYPE_OPTIONS,
		SUPPORTED_CURVE_INDEXERS,
		TAX_REGIME_LABELS,
		type SupportedCurveIndexer
	} from '#lib/finance/labels';
	import type { RfType, TaxRegime } from '#lib/server/db/schema';

	export interface FixedIncomeAssetFormInitial {
		name: string;
		ticker: string | null;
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

	let {
		action,
		submitLabel,
		initial = null,
		error = null,
		success = null,
		onSuccess
	}: {
		action: string;
		submitLabel: string;
		initial?: FixedIncomeAssetFormInitial | null;
		error?: string | null;
		success?: string | null;
		onSuccess?: () => void;
	} = $props();

	const BUY_DATE_ANNIVERSARY_TYPES = new Set<RfType>(['CDB', 'LCI', 'LCA']);

	let rfType = $derived<RfType>(initial?.rfType ?? 'CRA');
	let indexer = $derived<SupportedCurveIndexer>(initial?.indexer ?? 'IPCA_PLUS');
	let taxRegime = $derived<TaxRegime>(initial?.taxRegime ?? defaultTaxRegimeForRfType('CRA'));
	let anniversaryDay = $derived<string>(
		initial
			? String(initial.anniversaryDay ?? '')
			: String(defaultAnniversaryDayForRfType('CRA', 'IPCA_PLUS') ?? '')
	);
	let indexLagMonths = $derived<number>(
		initial
			? initial.indexLagMonths
			: defaultIndexLagForIndexer('IPCA_PLUS', defaultAnniversaryDayForRfType('CRA', 'IPCA_PLUS'))
	);
	let issueDate = $derived<string>(initial?.issueDate ?? '');

	let rateLabel = $derived(
		indexer === 'CDI_PCT'
			? 'Taxa (% do CDI)'
			: indexer === 'IPCA_PLUS'
				? 'Spread real (% a.a.)'
				: 'Taxa prefixada (% a.a.)'
	);

	let ratePlaceholder = $derived(
		indexer === 'CDI_PCT' ? 'Ex: 110' : indexer === 'IPCA_PLUS' ? 'Ex: 6,50' : 'Ex: 12,50'
	);

	/**
	 * Update default tax regime, anniversary day, and IPCA lag when Renda Fixa type changes.
	 */
	function handleRfTypeChange(nextType: RfType) {
		rfType = nextType;
		taxRegime = defaultTaxRegimeForRfType(nextType);
		const nextAnn = defaultAnniversaryDayForRfType(nextType, indexer);
		anniversaryDay = nextAnn ? String(nextAnn) : '';
		indexLagMonths = defaultIndexLagForIndexer(indexer, nextAnn);
	}

	/**
	 * Update default anniversary day and inflation lag when the indexer changes.
	 */
	function handleIndexerChange(nextIndexer: SupportedCurveIndexer) {
		indexer = nextIndexer;
		const nextAnn = defaultAnniversaryDayForRfType(rfType, nextIndexer);
		anniversaryDay = nextAnn ? String(nextAnn) : '';
		indexLagMonths = defaultIndexLagForIndexer(nextIndexer, nextAnn);
	}

	/**
	 * For bank-issued IPCA+ titles (CDB/LCI/LCA), derive anniversaryDay from issueDate
	 * when the user fills issueDate and anniversaryDay is still blank.
	 */
	function handleIssueDateChange(nextDate: string) {
		issueDate = nextDate;
		if (
			indexer === 'IPCA_PLUS' &&
			BUY_DATE_ANNIVERSARY_TYPES.has(rfType) &&
			!anniversaryDay &&
			/^\d{4}-\d{2}-\d{2}$/.test(nextDate)
		) {
			anniversaryDay = String(Number(nextDate.slice(8, 10)));
			indexLagMonths = 0;
		}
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
				onchange={(e) => handleRfTypeChange(e.currentTarget.value as RfType)}
			>
				{#each RF_TYPE_OPTIONS as typeOption (typeOption)}
					<option value={typeOption}>{RF_TYPE_LABELS[typeOption]}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			<span>Indexador *</span>
			<select
				class="input"
				name="indexer"
				value={indexer}
				onchange={(e) => handleIndexerChange(e.currentTarget.value as SupportedCurveIndexer)}
			>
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
					Dia de aniversário (1–31)
					<HelpTooltip label="Como funciona o dia de aniversário">
						Dia do mês em que o ciclo do IPCA vira. O IPCA mensal é calculado pro-rata nos dias
						úteis entre (aniversário M, aniversário M+1].<br />
						Tesouro/CRA/CRI/Debêntures: Sempre dia 15.<br/>
						CDBs: Dia da compra.<br />
						Deixe vazio para usar mês-calendário.
					</HelpTooltip>
				</span>
				<input
					class="input num"
					name="anniversaryDay"
					type="number"
					min="1"
					max="31"
					placeholder="Ex: 15 (vazio = auto/mês civil)"
					bind:value={anniversaryDay}
				/>
			</label>

			<label class="field">
				<span>
					Defasagem IPCA (meses)
					<HelpTooltip label="Como funciona a defasagem de IPCA">
						Quantos meses voltar ao consultar o IPCA do período.<br /><br />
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
			<input
				class="input num"
				name="issueDate"
				type="date"
				value={issueDate}
				onchange={(e) => handleIssueDateChange(e.currentTarget.value)}
			/>
		</label>

		<label class="field">
			<span>Vencimento (opcional)</span>
			<input
				class="input num"
				name="maturityDate"
				type="date"
				value={initial?.maturityDate ?? ''}
			/>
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
		<button class="btn btn--primary" type="submit">{submitLabel}</button>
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
