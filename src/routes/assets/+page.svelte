<script lang="ts">
	import { enhance } from '$app/forms';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import {
		defaultAnniversaryDayForRfType,
		defaultIndexLagForIndexer,
		defaultTaxRegimeForRfType,
		INDEXER_LABELS,
		IPCA_ANNIVERSARY_HELP,
		IPCA_LAG_HELP,
		RF_TYPE_LABELS,
		RF_TYPE_OPTIONS,
		SUPPORTED_CURVE_INDEXERS,
		TAX_REGIME_LABELS,
		type SupportedCurveIndexer
	} from '#lib/finance/labels';
	import type { RfType, TaxRegime } from '#lib/server/db/schema';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let showCreateForm = $state(false);
	let rfType = $state<RfType>('CRA');
	let indexer = $state<SupportedCurveIndexer>('IPCA_PLUS');
	let taxRegime = $state<TaxRegime>(defaultTaxRegimeForRfType('CRA'));
	let anniversaryDay = $state<string>(
		String(defaultAnniversaryDayForRfType('CRA', 'IPCA_PLUS') ?? '')
	);
	let indexLagMonths = $state<number>(
		defaultIndexLagForIndexer('IPCA_PLUS', defaultAnniversaryDayForRfType('CRA', 'IPCA_PLUS'))
	);

	let isFormVisible = $derived(
		showCreateForm || data.assets.length === 0 || Boolean(form?.createError)
	);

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
</script>

<section class="page-head">
	<div>
		<h1>Ativos — Renda Fixa</h1>
		<p class="muted">
			Cadastre títulos de Renda Fixa e acompanhe Marcação na Curva vs. Mercado por ativo.
		</p>
	</div>
	{#if data.assets.length > 0}
		<button
			class="btn btn--primary"
			type="button"
			onclick={() => (showCreateForm = !showCreateForm)}
		>
			{isFormVisible ? 'Fechar formulário' : '+ Novo ativo'}
		</button>
	{/if}
</section>

{#if form?.deleteError}
	<p class="alert alert--error">{form.deleteError}</p>
{/if}
{#if form?.deleteSuccess}
	<p class="alert alert--success">{form.deleteSuccess}</p>
{/if}

<div class="stack">
	{#if isFormVisible}
		<section class="card">
			<h2>Novo título de Renda Fixa</h2>
			<p class="muted">
				Após salvar, você será levado à página do ativo para registrar compras, cupons, amortizações
				e marcações a mercado.
			</p>

			{#if form?.createError}
				<p class="alert alert--error">{form.createError}</p>
			{/if}

			<form method="POST" action="?/createAsset" use:enhance class="asset-form">
				<div class="form-grid">
					<label class="field span-2">
						<span>Nome do ativo *</span>
						<input
							class="input"
							name="name"
							type="text"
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
								<HelpTooltip
									text={IPCA_ANNIVERSARY_HELP}
									label="Como funciona o dia de aniversário"
								/>
							</span>
							<input
								class="input num"
								name="anniversaryDay"
								type="number"
								min="1"
								max="31"
								placeholder="Ex: 15 (vazio = mês civil)"
								bind:value={anniversaryDay}
							/>
						</label>

						<label class="field">
							<span>
								Defasagem IPCA (meses)
								<HelpTooltip text={IPCA_LAG_HELP} label="Como funciona a defasagem de IPCA" />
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
						<input class="input" name="ticker" type="text" placeholder="Ex: CRA02300..." />
					</label>

					<label class="field">
						<span>Emissor (opcional)</span>
						<input
							class="input"
							name="issuer"
							type="text"
							placeholder="Ex: JBS, Tesouro Nacional"
						/>
					</label>

					<label class="field">
						<span>Data de emissão (opcional)</span>
						<input class="input num" name="issueDate" type="date" />
					</label>

					<label class="field">
						<span>Vencimento (opcional)</span>
						<input class="input num" name="maturityDate" type="date" />
					</label>

					<label class="field span-2">
						<span>Observações (opcional)</span>
						<input
							class="input"
							name="notes"
							type="text"
							placeholder="Ex: Juros semestrais em maio/novembro"
						/>
					</label>
				</div>

				<div class="form-actions">
					<button class="btn btn--primary" type="submit">Criar ativo</button>
				</div>
			</form>
		</section>
	{/if}

	{#if data.assets.length > 0}
		<section class="card">
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Ativo</th>
							<th>Tipo / Taxa</th>
							<th>Vencimento</th>
							<th class="num-right">Principal Restante</th>
							<th class="num-right">Curva (Bruto)</th>
							<th class="num-right">Mercado (Bruto)</th>
							<th class="num-right">Lucro Total (Curva)</th>
						</tr>
					</thead>
					<tbody>
						{#each data.assets as item (item.id)}
							<tr>
								<td>
									<a href="/assets/{item.id}" class="asset-link">
										<strong>{item.name}</strong>
									</a>
									{#if item.ticker || item.issuer}
										<div class="sub muted">
											{[item.ticker, item.issuer].filter(Boolean).join(' · ')}
										</div>
									{/if}
								</td>
								<td>
									<div class="badges">
										{#if item.rfType}
											<span class="badge">{RF_TYPE_LABELS[item.rfType]}</span>
										{/if}
										<span class="badge badge--accent num">{item.rateFormatted}</span>
									</div>
								</td>
								<td class="num muted">{item.maturityDate ?? '—'}</td>
								<td class="num num-right">{item.remainingCostBasisFormatted}</td>
								<td class="num num-right">
									<div>{item.curveValueFormatted}</div>
									{#if item.isEstimated}
										<span class="badge badge--warning">Estimado</span>
									{/if}
								</td>
								<td class="num num-right">
									{#if item.marketValueFormatted}
										{item.marketValueFormatted}
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">
									<span
										class:positive={item.totalReturnCurveSign > 0}
										class:negative={item.totalReturnCurveSign < 0}
									>
										{item.totalReturnCurveFormatted}
									</span>
									{#if item.totalReturnPercentCurveFormatted}
										<div
											class="sub"
											class:positive={item.totalReturnCurveSign > 0}
											class:negative={item.totalReturnCurveSign < 0}
										>
											{item.totalReturnPercentCurveFormatted}
										</div>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
</div>

<style>
	.page-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	section > p.muted {
		margin: 0 0 1rem;
		font-size: 0.92rem;
	}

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

	.asset-link {
		color: var(--accent);
	}

	.asset-link:hover {
		text-decoration: underline;
	}

	.sub {
		font-size: 0.8rem;
		margin-top: 0.15rem;
	}

	.badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	@media (max-width: 640px) {
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
