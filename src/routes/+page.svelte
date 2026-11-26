<script lang="ts">
	import AllocationCard from '#lib/components/AllocationCard.svelte';
	import AllocationPieCard from '#lib/components/AllocationPieCard.svelte';
	import DateInput from '#lib/components/DateInput.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import PerformanceChartCard from '#lib/components/PerformanceChartCard.svelte';
	import SortableTh from '#lib/components/SortableTh.svelte';
	import { ZERO } from '#lib/finance/decimal';
	import { ASSET_CLASS_LABELS, formatIndexerRate, RF_TYPE_SHORT_LABELS } from '#lib/finance/labels';
	import { isoToBrDate } from '#lib/utils/date';
	import { createTableSort } from '#lib/utils/table-sort.svelte';
	import type { PageData } from './$types';

	type DashboardPositionRow = PageData['dashboard']['openPositions'][number];

	/**
	 * Format a position's class/type and rate into a single sortable label.
	 */
	function formatPositionTypeSortValue(item: DashboardPositionRow): string {
		if (item.assetClass === 'RENDA_FIXA') {
			const typeLabel = item.rfType ? RF_TYPE_SHORT_LABELS[item.rfType] : 'RF';
			if (item.indexer && item.rate) {
				return `${typeLabel} ${formatIndexerRate(item.indexer, item.rate)}`;
			}
			return typeLabel;
		}
		return ASSET_CLASS_LABELS[item.assetClass];
	}

	const { data }: { data: PageData } = $props();
	const d = $derived(data.dashboard);

	let valuationMode = $state<'CURVE' | 'MARKET'>('CURVE');

	const activeValuation = $derived.by(() => {
		if (valuationMode === 'CURVE') {
			return {
				grossValue: d.curveGrossValue,
				netValue: d.curveNetValue,
				estimatedIr: d.curveEstimatedIr,
				unrealizedGain: d.unrealizedGainCurve,
				totalReturnGross: d.totalReturnCurveGross,
				totalReturnPercentGross: d.totalReturnCurvePercentGross,
				totalReturnNet: d.totalReturnCurveNet,
				totalReturnPercentNet: d.totalReturnCurvePercentNet,
				xirrGross: d.xirrCurveGross,
				xirrNet: d.xirrCurveNet
			};
		}
		if (!d.market) return null;
		return {
			grossValue: d.market.grossValue,
			netValue: d.market.netValue,
			estimatedIr: d.market.estimatedIr,
			unrealizedGain: d.market.unrealizedGain,
			totalReturnGross: d.market.totalReturnGross,
			totalReturnPercentGross: d.market.totalReturnPercentGross,
			totalReturnNet: d.market.totalReturnNet,
			totalReturnPercentNet: d.market.totalReturnPercentNet,
			xirrGross: d.market.xirrGross,
			xirrNet: d.market.xirrNet
		};
	});

	const openPositionsSort = createTableSort(
		() => d.openPositions,
		{
			name: { kind: 'text', value: (r) => r.name },
			type: { kind: 'text', value: formatPositionTypeSortValue },
			maturityDate: { kind: 'date', value: (r) => r.maturityDate },
			curveGross: { kind: 'decimal', value: (r) => r.curveGross },
			marketGross: { kind: 'decimal', value: (r) => r.marketGross },
			totalReturnCurve: { kind: 'decimal', value: (r) => r.totalReturnCurve },
			portfolioShare: { kind: 'decimal', value: (r) => r.portfolioShare }
		},
		{ key: 'portfolioShare', dir: 'desc' }
	);
</script>

<section class="page-head">
	<div>
		<h1>Dashboard — Portfólio Consolidado</h1>
		<p class="muted">
			Visão consolidada da carteira em <span class="num">{isoToBrDate(data.asOfDate)}</span>: Curva
			vs. Mercado, Bruto vs. Líquido, TIR e alocações.
		</p>
	</div>

	<div class="head-controls">
		<form method="GET" class="asof-form">
			<label class="field">
				<span>Data-base</span>
				<div class="asof-row">
					<div class="asof-input">
						<DateInput name="asOf" value={data.asOfDate} required />
					</div>
					<button class="btn btn--outlined" type="submit">Calcular</button>
				</div>
			</label>
		</form>
		<a href="/assets" class="btn btn--filled">+ Novo ativo</a>
	</div>
</section>

{#if d.evaluationErrors.length > 0}
	{#each d.evaluationErrors as err (err.assetId)}
		<p class="alert alert--error">
			Erro ao calcular <strong>{err.assetName}</strong>: {err.error}
		</p>
	{/each}
{/if}

{#if d.estimatedPositionCount > 0}
	<p class="alert alert--warning">
		<strong>Curva estimada:</strong>
		{d.estimatedPositionCount} posição(ões) em aberto utilizam taxas estimadas para dias sem histórico
		do BCB.
		<a href="/settings" class="inline-link">Sincronizar índices BCB →</a>
	</p>
{/if}

{#if d.totalAssetCount === 0}
	<section class="card empty-card">
		<h2>Sua carteira ainda está vazia</h2>
		<p class="muted">
			Cadastre seu primeiro título de Renda Fixa e registre seus lançamentos para acompanhar a
			evolução na curva, marcação a mercado, IR estimado e projeções até o vencimento.
		</p>
		<div class="empty-actions">
			<a href="/assets" class="btn btn--filled">Cadastrar primeiro ativo</a>
			<a href="/settings" class="btn btn--outlined">Configurar corretoras e índices BCB</a>
		</div>
	</section>
{:else}
	<!-- Valuation Mode Toolbar & 6-card Consolidated KPI Grid -->
	<div class="kpi-toolbar">
		<div class="mode-toggle" role="group" aria-label="Base de avaliação dos indicadores">
			<button
				type="button"
				class="mode-toggle__btn"
				class:mode-toggle__btn--active={valuationMode === 'CURVE'}
				aria-pressed={valuationMode === 'CURVE'}
				onclick={() => (valuationMode = 'CURVE')}
			>
				Na Curva
			</button>
			<button
				type="button"
				class="mode-toggle__btn"
				class:mode-toggle__btn--active={valuationMode === 'MARKET'}
				aria-pressed={valuationMode === 'MARKET'}
				onclick={() => (valuationMode = 'MARKET')}
			>
				A Mercado
			</button>
		</div>

		<p class="mode-note muted">
			{#if valuationMode === 'CURVE'}
				Indicadores na curva ANBIMA (RF) e última cotação (RV/Fundos).
			{:else if d.market}
				Marcação a mercado em {d.market.markedToMarketCount} de {d.market.openPositionCount} posição(ões)
				em aberto; demais usam Curva como fallback.
			{:else}
				Nenhuma marcação a mercado registrada até {isoToBrDate(data.asOfDate)}.
			{/if}
		</p>
	</div>

	<section class="kpi-grid">
		<article class="card kpi">
			<span class="kpi__label">
				Patrimônio (Bruto)
				<HelpTooltip
					label={valuationMode === 'CURVE'
						? 'Como é calculado o Patrimônio na Curva'
						: 'Como funciona a marcação parcial a mercado'}
				>
					{#if valuationMode === 'CURVE'}
						Soma o valor acumulado na curva ANBIMA (252 d.u./ano) dos títulos de Renda Fixa e a
						última cotação registrada (ou custo médio quando sem cotação) de FIIs, ETFs, Fundos e
						Ações, com IR estimado por ativo/lote.
					{:else}
						Soma os valores de mercado dos ativos com PU registrado até a data-base e utiliza o
						valor na curva como fallback para os demais ativos em aberto.
					{/if}
				</HelpTooltip>
				{#if valuationMode === 'CURVE' && d.estimatedPositionCount > 0}
					<span class="badge badge--warning">Estimado</span>
				{/if}
			</span>
			{#if activeValuation}
				<strong class="kpi__value"><Money value={activeValuation.grossValue} /></strong>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<strong><Money value={activeValuation.netValue} /></strong>
					<span class="muted">· IR est.:</span>
					<Money value={activeValuation.estimatedIr} />
				</span>
				<span class="kpi__sub">
					{#if valuationMode === 'MARKET' && d.market}
						<span class="muted">vs. Curva:</span>
						<Money value={d.market.deltaVsCurveGross} signed />
						{#if d.market.deltaPercentVsCurve}
							(<Percent value={d.market.deltaPercentVsCurve} signed />)
						{/if}
					{:else}
						<span class="muted">Em aberto:</span>
						<Money value={activeValuation.unrealizedGain} signed />
					{/if}
				</span>
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">
					Nenhuma marcação registrada até {isoToBrDate(data.asOfDate)}.
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">Lucro Total (Bruto)</span>
			{#if activeValuation}
				<div class="kpi__value-row">
					<strong class="kpi__value">
						<Money value={activeValuation.totalReturnGross} signed />
					</strong>
					{#if activeValuation.totalReturnPercentGross}
						<span class="kpi__value-pct">
							(<Percent value={activeValuation.totalReturnPercentGross} signed />)
						</span>
					{/if}
				</div>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<strong><Money value={activeValuation.totalReturnNet} signed /></strong>
					{#if activeValuation.totalReturnPercentNet}
						(<Percent value={activeValuation.totalReturnPercentNet} signed />)
					{/if}
				</span>
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">Sem marcação a mercado disponível.</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">
				TIR (XIRR) (Bruto)
				<HelpTooltip label="Como é calculada a TIR consolidada">
					Taxa Interna de Retorno anualizada (base 365 dias corridos) consolidando todos os aportes,
					cupons, proventos, amortizações, vendas e o saldo atual de toda a carteira.
				</HelpTooltip>
			</span>
			{#if activeValuation?.xirrGross}
				<strong class="kpi__value">
					<Percent value={activeValuation.xirrGross} signed suffix=" a.a." />
				</strong>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<strong><Percent value={activeValuation.xirrNet} signed suffix=" a.a." /></strong>
				</span>
			{:else if !activeValuation}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">Sem marcação a mercado disponível.</span>
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">
					Necessário ao menos 1 dia corrido entre os fluxos de caixa.
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">Principal Restante</span>
			<strong class="kpi__value"><Money value={d.remainingCostBasis} /></strong>
			<span class="kpi__sub muted">
				Investido: <Money value={d.totalInvested} /> ·
				<span class="num">{d.openPositionCount}</span> ativo(s) em aberto
			</span>
		</article>

		<article class="card kpi">
			<span class="kpi__label">Caixa Recebido</span>
			<strong class="kpi__value"><Money value={d.totalCashReceivedNet} /></strong>
			<span class="kpi__sub muted">
				Rendimentos: <Money value={d.totalCouponsNet} /> · Amortiz.:
				<Money value={d.totalAmortizationsNet} />
			</span>
			{#if d.totalSalesNet.gt(ZERO)}
				<span class="kpi__sub muted">
					Vendas / Venc.: <Money value={d.totalSalesNet} />
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">
				Segurança da Carteira
				<HelpTooltip label="Como é calculada a Segurança da Carteira">
					Percentual do patrimônio na curva alocado em títulos soberanos ou protegidos pelo FGC
					(Tesouro, CDB, LCI e LCA). CRI, CRA, Debêntures e demais classes são contabilizados como
					não protegidos.
					<br /><br />
					Cálculo simplificado por tipo de ativo (não verifica o teto por emissor do FGC).
				</HelpTooltip>
			</span>
			{#if d.safety.protectedShare}
				<strong class="kpi__value">
					<Percent value={d.safety.protectedShare} decimals={1} />
				</strong>
				<span class="kpi__sub muted">
					Protegido: <Money value={d.safety.protectedGrossValue} />
					({d.safety.protectedAssetCount})
				</span>
				<span class="kpi__sub muted">
					Outros: <Money value={d.safety.unprotectedGrossValue} />
					({d.safety.unprotectedAssetCount})
				</span>
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">Nenhuma posição em aberto.</span>
			{/if}
		</article>
	</section>

	<!-- Performance vs. Benchmarks -->
	<PerformanceChartCard performance={d.performance} {valuationMode} asOfDate={data.asOfDate} />

	<!-- Allocation Breakdowns -->
	{#if d.openPositionCount > 0}
		<section class="alloc-grid">
			<AllocationPieCard title="Alocação por Classe" items={d.byAssetClass} />
			<AllocationPieCard title="Alocação por Indexador" subtitle="Renda Fixa" items={d.byIndexer} />
			<AllocationCard title="Alocação por Vencimento" subtitle="Renda Fixa" items={d.byMaturity} />
		</section>
	{/if}

	<!-- Open Positions Table -->
	{#if d.openPositions.length > 0}
		<section class="card">
			<div class="section-head">
				<h2>Posições em Aberto</h2>
				<a href="/assets" class="inline-link">Gerenciar todos os ativos →</a>
			</div>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<SortableTh sort={openPositionsSort} column="name">Ativo</SortableTh>
							<SortableTh sort={openPositionsSort} column="type">Tipo / Taxa</SortableTh>
							<SortableTh sort={openPositionsSort} column="maturityDate">Vencimento</SortableTh>
							<SortableTh sort={openPositionsSort} column="curveGross" align="right">
								Curva (Bruto / Líq.)
							</SortableTh>
							<SortableTh sort={openPositionsSort} column="marketGross" align="right">
								Mercado (Bruto / Líq.)
							</SortableTh>
							<SortableTh sort={openPositionsSort} column="totalReturnCurve" align="right">
								Lucro na Curva
							</SortableTh>
							<SortableTh sort={openPositionsSort} column="portfolioShare" align="right">
								% Carteira
							</SortableTh>
						</tr>
					</thead>
					<tbody>
						{#each openPositionsSort.rows as item (item.id)}
							<tr>
								<td>
									<a href="/assets/{item.id}" class="asset-link">
										<strong>{item.name}</strong>
									</a>
									{#if item.ticker ?? item.brokerName}
										<div class="sub muted">
											{[item.ticker, item.brokerName].filter(Boolean).join(' · ')}
										</div>
									{/if}
								</td>
								<td>
									<div class="badges">
										{#if item.assetClass === 'RENDA_FIXA'}
											{#if item.rfType}
												<span class="badge">{RF_TYPE_SHORT_LABELS[item.rfType]}</span>
											{/if}
											{#if item.indexer && item.rate}
												<span class="badge badge--accent">
													{formatIndexerRate(item.indexer, item.rate)}
												</span>
											{/if}
										{:else}
											<span class="badge">{ASSET_CLASS_LABELS[item.assetClass]}</span>
										{/if}
									</div>
								</td>
								<td class="num muted">
									{item.maturityDate ? isoToBrDate(item.maturityDate) : '—'}
								</td>
								<td class="num num-right">
									<div class:estimated-value={item.isEstimated}>
										<Money value={item.curveGross} prefix={item.isEstimated ? '~' : ''} />
									</div>
									<div class="sub muted">Líq.: <Money value={item.curveNet} /></div>
								</td>
								<td class="num num-right">
									{#if item.marketGross}
										<div><Money value={item.marketGross} /></div>
										<div class="sub muted">Líq.: <Money value={item.marketNet} /></div>
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">
									<Money value={item.totalReturnCurve} signed />
									{#if item.totalReturnPercentCurve}
										<div class="sub">
											<Percent value={item.totalReturnPercentCurve} signed />
											<span class="muted">bruto</span>
										</div>
									{/if}
									<div class="sub muted">Líq.: <Money value={item.netTotalReturnCurve} /></div>
								</td>
								<td class="num num-right">
									<strong><Percent value={item.portfolioShare} decimals={1} /></strong>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
{/if}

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

	.head-controls {
		display: flex;
		align-items: flex-end;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.asof-row {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.asof-input {
		width: 145px;
	}

	.inline-link {
		color: var(--accent);
		text-decoration: underline;
		font-weight: 600;
		font-size: 0.88rem;
	}

	.empty-card {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		align-items: flex-start;
	}

	.empty-card h2,
	.empty-card p {
		margin: 0;
	}

	.empty-actions {
		display: flex;
		gap: 0.65rem;
		flex-wrap: wrap;
		margin-top: 0.35rem;
	}

	.kpi-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.85rem;
	}

	.mode-toggle {
		display: inline-flex;
		padding: 0.2rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface-muted);
		gap: 0.2rem;
	}

	.mode-toggle__btn {
		padding: 0.35rem 0.8rem;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--text-muted);
		font-size: 0.84rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}

	.mode-toggle__btn:hover {
		color: var(--text);
	}

	.mode-toggle__btn--active {
		background: var(--surface);
		color: var(--accent);
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
	}

	.mode-note {
		margin: 0;
		font-size: 0.84rem;
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 0.9rem;
		margin-bottom: 1.25rem;
	}

	.kpi {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		padding: 1rem 1.1rem;
	}

	.kpi__label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.kpi__value {
		font-size: 1.3rem;
		line-height: 1.25;
	}

	.kpi__value-row {
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.kpi__value-pct {
		font-size: 0.9rem;
		font-weight: 600;
	}

	.kpi__sub {
		font-size: 0.82rem;
	}

	.alloc-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 1rem;
		margin-bottom: 1.25rem;
	}

	.section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.section-head h2 {
		margin: 0;
		font-size: 1.1rem;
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
		flex-wrap: nowrap;
		align-items: center;
		gap: 0.35rem;
		white-space: nowrap;
	}

	.estimated-value {
		color: var(--warning);
		font-weight: 600;
	}
</style>
