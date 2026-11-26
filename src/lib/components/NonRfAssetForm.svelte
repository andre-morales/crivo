<script lang="ts">
	import { enhance } from '$app/forms';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import {
		defaultTaxRegimeForAssetClass,
		TAX_REGIME_LABELS,
		TAX_REGIMES_BY_ASSET_CLASS
	} from '#lib/finance/labels';
	import type { AssetClass, TaxRegime } from '#lib/server/db/schema';

	export interface NonRfAssetFormInitial {
		name: string;
		ticker: string | null;
		brokerId: number | null;
		taxRegime: TaxRegime;
		issuer: string | null;
		notes: string | null;
	}

	const {
		action,
		submitLabel,
		assetClass,
		brokers,
		initial = null,
		error = null,
		success = null,
		onSuccess
	}: {
		action: string;
		submitLabel: string;
		assetClass: Exclude<AssetClass, 'RENDA_FIXA'>;
		brokers: ReadonlyArray<{ id: number; name: string }>;
		initial?: NonRfAssetFormInitial | null;
		error?: string | null;
		success?: string | null;
		onSuccess?: () => void;
	} = $props();

	let taxRegime = $derived<TaxRegime>(
		initial?.taxRegime ?? defaultTaxRegimeForAssetClass(assetClass)
	);

	const allowedTaxRegimes = $derived(TAX_REGIMES_BY_ASSET_CLASS[assetClass]);

	const NAME_PLACEHOLDERS: Record<Exclude<AssetClass, 'RENDA_FIXA'>, string> = {
		FII: 'Ex: CSHG Logística',
		ETF: 'Ex: iShares S&P 500',
		FUNDO: 'Ex: Alaska Black FIC FIA',
		ACAO: 'Ex: Itaú Unibanco PN'
	};

	const TICKER_PLACEHOLDERS: Record<Exclude<AssetClass, 'RENDA_FIXA'>, string> = {
		FII: 'Ex: HGLG11',
		ETF: 'Ex: IVVB11',
		FUNDO: 'Ex: CNPJ ou código (opcional)',
		ACAO: 'Ex: ITUB4'
	};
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
	<input type="hidden" name="assetClass" value={assetClass} />

	<div class="form-grid">
		<label class="field span-2">
			<span>Nome do ativo *</span>
			<input
				class="input"
				name="name"
				type="text"
				value={initial?.name ?? ''}
				placeholder={NAME_PLACEHOLDERS[assetClass]}
				required
			/>
		</label>

		<label class="field">
			<span>{assetClass === 'FUNDO' ? 'Código / CNPJ (opcional)' : 'Ticker (opcional)'}</span>
			<input
				class="input"
				name="ticker"
				type="text"
				value={initial?.ticker ?? ''}
				placeholder={TICKER_PLACEHOLDERS[assetClass]}
			/>
		</label>

		<label class="field">
			<span>
				Regime tributário
				<HelpTooltip label="Como escolher o regime tributário">
					{#if assetClass === 'FUNDO'}
						<strong>Fundo Longo Prazo:</strong> maioria dos fundos RF e Multimercados (carteira &gt;
						365d). IR regressivo 22,5%→15% + come-cotas 15%.
						<br /><br />
						<strong>Fundo Curto Prazo:</strong> carteira ≤ 365d. IR 22,5%→20% + come-cotas 20%.
						<br /><br />
						<strong>Renda Variável:</strong> Fundos de Ações (FIA / FIC FIA). IR fixo de 15% no
						resgate, sem come-cotas.
						<br /><br />
						<strong>Isento de IR:</strong> fundos incentivados isentos para PF (ex.: FI-Infra).
					{:else if assetClass === 'FII'}
						<strong>FII:</strong> 20% sobre ganho de capital na venda de cotas (dividendos isentos).
						<br /><br />
						<strong>Isento de IR:</strong> fundos listados isentos de ganho de capital (ex.: FI-Infra).
					{:else if assetClass === 'ETF'}
						<strong>Renda Variável:</strong> 15% sobre ganho de capital na venda (padrão para ETFs
						de ações e ETFs de RF com prazo médio &gt; 2 anos, como B5P211/IMAB11).
						<br /><br />
						<strong>Isento de IR:</strong> caso possua isenção específica.
					{:else}
						<strong>Renda Variável:</strong> 15% sobre ganho de capital na venda (não controla a isenção
						mensal de vendas até R$ 20 mil).
					{/if}
				</HelpTooltip>
			</span>
			<select class="input" name="taxRegime" bind:value={taxRegime}>
				{#each allowedTaxRegimes as regime (regime)}
					<option value={regime}>{TAX_REGIME_LABELS[regime]}</option>
				{/each}
			</select>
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

		<label class="field">
			<span>{assetClass === 'FUNDO' ? 'Gestora (opcional)' : 'Gestora / Emissor (opcional)'}</span>
			<input
				class="input"
				name="issuer"
				type="text"
				value={initial?.issuer ?? ''}
				placeholder={assetClass === 'FUNDO'
					? 'Ex: SPX, Verde, BTG'
					: 'Ex: Credit Suisse, BlackRock'}
			/>
		</label>

		<label class="field span-2">
			<span>Observações (opcional)</span>
			<input
				class="input"
				name="notes"
				type="text"
				value={initial?.notes ?? ''}
				placeholder="Ex: Estratégia previdenciária / longo prazo"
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
