<script lang="ts">
	import AllocationCard from '#lib/components/AllocationCard.svelte';
	import AllocationPieCard from '#lib/components/AllocationPieCard.svelte';
	import DateInput from '#lib/components/DateInput.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import SortableTh from '#lib/components/SortableTh.svelte';
	import { decimalSign } from '#lib/finance/decimal';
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
	<!-- 6-card Consolidated KPI Grid -->
	<section class="kpi-grid">
		<article class="card kpi">
			<span class="kpi__label">Principal Restante</span>
			<strong class="kpi__value"><Money value={d.remainingCostBasis} /></strong>
			<span class="kpi__sub muted">
				Investido: <Money value={d.totalInvested} /> ·
				<span class="num">{d.openPositionCount}</span> ativo(s) em aberto
			</span>
		</article>

		<article class="card kpi">
			<span class="kpi__label">
				Patrimônio na Curva (Bruto)
				<HelpTooltip label="Como é calculado o Patrimônio na Curva">
					Soma o valor acumulado na curva ANBIMA (252 d.u./ano) dos títulos de Renda Fixa e a última
					cotação registrada (ou custo médio quando sem cotação) de FIIs, ETFs, Fundos e Ações, com
					IR estimado por ativo/lote.
				</HelpTooltip>
				{#if d.estimatedPositionCount > 0}
					<span class="badge badge--warning">Estimado</span>
				{/if}
			</span>
			<strong class="kpi__value"><Money value={d.curveGrossValue} /></strong>
			<span class="kpi__sub">
				<span class="muted">Líquido:</span>
				<strong><Money value={d.curveNetValue} /></strong>
				<span class="muted">· IR est.:</span>
				<Money value={d.curveEstimatedIr} />
			</span>
			<span class="kpi__sub">
				<span class="muted">Em aberto:</span>
				<Money value={d.unrealizedGainCurve} signed />
			</span>
		</article>

		<article class="card kpi">
			<span class="kpi__label">
				Patrimônio a Mercado (Bruto)
				<HelpTooltip label="Como funciona a marcação parcial a mercado">
					Soma os valores de mercado dos ativos com PU registrado até a data-base e utiliza o valor
					na curva como fallback para os demais ativos em aberto.
				</HelpTooltip>
			</span>
			{#if d.market}
				<strong class="kpi__value"><Money value={d.market.grossValue} /></strong>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<strong><Money value={d.market.netValue} /></strong>
					<span class="muted">· IR est.:</span>
					<Money value={d.market.estimatedIr} />
				</span>
				<span class="kpi__sub">
					<span class="muted">vs. Curva:</span>
					<Money value={d.market.deltaVsCurveGross} signed />
					{#if d.market.deltaPercentVsCurve}
						(<Percent value={d.market.deltaPercentVsCurve} signed />)
					{/if}
				</span>
				<span class="kpi__sub muted">
					{d.market.markedToMarketCount} de {d.market.openPositionCount} marcado(s) a mercado
				</span>
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">
					Nenhuma marcação a mercado registrada até {isoToBrDate(data.asOfDate)}.
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">Caixa Recebido (Líquido)</span>
			<strong class="kpi__value"><Money value={d.totalCashReceivedNet} /></strong>
			<span class="kpi__sub muted">
				Cupons: <Money value={d.totalCouponsNet} /> · Amortiz.:
				<Money value={d.totalAmortizationsNet} />
			</span>
			{#if decimalSign(d.totalSalesNet) > 0}
				<span class="kpi__sub muted">
					Vendas / Venc.: <Money value={d.totalSalesNet} />
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">Lucro Total (Curva)</span>
			<strong class="kpi__value">
				<Money value={d.totalReturnCurveGross} signed />
			</strong>
			<span class="kpi__sub">
				{#if d.totalReturnCurvePercentGross}
					<Percent value={d.totalReturnCurvePercentGross} signed />
					<span class="muted">bruto · Líq.:</span>
				{:else}
					<span class="muted">Líquido:</span>
				{/if}
				<Money value={d.totalReturnCurveNet} signed />
				{#if d.totalReturnCurvePercentNet}
					(<Percent value={d.totalReturnCurvePercentNet} signed />)
				{/if}
			</span>
			{#if d.market}
				<span class="kpi__sub">
					<span class="muted">A Mercado:</span>
					<Money value={d.market.totalReturnGross} signed />
					<span class="muted">· Líq.:</span>
					<Money value={d.market.totalReturnNet} signed />
				</span>
			{/if}
		</article>

		<article class="card kpi">
			<span class="kpi__label">
				TIR (XIRR) da Carteira
				<HelpTooltip label="Como é calculada a TIR consolidada">
					Taxa Interna de Retorno anualizada (base 365 dias corridos) consolidando todos os aportes,
					cupons, amortizações, vendas e o saldo atual de toda a carteira.
				</HelpTooltip>
			</span>
			{#if d.xirrCurveGross}
				<strong class="kpi__value">
					<Percent value={d.xirrCurveGross} signed suffix=" a.a." />
				</strong>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<Percent value={d.xirrCurveNet} signed suffix=" a.a." />
				</span>
				{#if d.market?.xirrGross}
					<span class="kpi__sub">
						<span class="muted">A Mercado:</span>
						<Percent value={d.market.xirrGross} signed />
						<span class="muted">· Líq.:</span>
						<Percent value={d.market.xirrNet} signed />
					</span>
				{/if}
			{:else}
				<strong class="kpi__value muted">—</strong>
				<span class="kpi__sub muted">
					Necessário ao menos 1 dia corrido entre os fluxos de caixa.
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
											<span class="badge badge--accent">{ASSET_CLASS_LABELS[item.assetClass]}</span>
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

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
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
