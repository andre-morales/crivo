<script lang="ts">
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import { formatPU, formatQuantity } from '#lib/finance/decimal';
	import type { FixedIncomePositionSummary } from '#lib/finance/fixed-income/position';
	import { formatIndexerRate } from '#lib/finance/labels';
	import type { Indexer } from '#lib/server/db/schema';
	import { isoToBrDate } from '#lib/utils/date';

	const {
		position,
		indexer,
		asOfDate
	}: {
		position: FixedIncomePositionSummary;
		indexer: Indexer;
		asOfDate: string;
	} = $props();

	let valuationMode = $state<'CURVE' | 'MARKET'>('CURVE');

	const activeValuation = $derived.by(() => {
		if (valuationMode === 'CURVE') {
			return {
				grossValue: position.curve.totalCurveValue,
				netValue: position.netCurveValue,
				estimatedIr: position.estimatedIrCurve,
				unitPrice: position.curveUnitPrice,
				unitPriceDate: null as string | null,
				unrealizedGain: position.unrealizedGainCurve,
				totalReturnGross: position.totalReturnCurve,
				totalReturnPercentGross: position.totalReturnPercentCurve,
				totalReturnNet: position.netTotalReturnCurve,
				totalReturnPercentNet: position.netTotalReturnPercentCurve,
				xirrGross: position.xirrCurveGross,
				xirrNet: position.xirrCurveNet
			};
		}

		if (!position.market) return null;
		return {
			grossValue: position.market.totalValue,
			netValue: position.market.netValue,
			estimatedIr: position.market.estimatedIr,
			unitPrice: position.market.unitPrice,
			unitPriceDate: position.market.date,
			unrealizedGain: position.market.unrealizedGain,
			totalReturnGross: position.market.totalReturn,
			totalReturnPercentGross: position.market.totalReturnPercent,
			totalReturnNet: position.market.netTotalReturn,
			totalReturnPercentNet: position.market.netTotalReturnPercent,
			xirrGross: position.market.xirrGross,
			xirrNet: position.market.xirrNet
		};
	});
</script>

{#if position.curve.isEstimated}
	<p class="alert alert--warning">
		<strong>Curva estimada:</strong> o cache do BCB está disponível até
		<span class="num">
			{position.curve.dataAvailableUntil
				? isoToBrDate(position.curve.dataAvailableUntil)
				: 'sem histórico'}
		</span>. Os dias faltantes usaram a última taxa conhecida ou premissas globais.
		<a href="/settings" class="inline-link">Sincronizar índices BCB →</a>
	</p>
{/if}

<!-- Valuation Mode Toolbar & 6-card 3x2 KPI Grid -->
<div class="kpi-toolbar">
	<div class="segmented" role="group" aria-label="Base de avaliação dos indicadores">
		<button
			type="button"
			class="segmented__btn"
			class:segmented__btn--active={valuationMode === 'CURVE'}
			aria-pressed={valuationMode === 'CURVE'}
			onclick={() => (valuationMode = 'CURVE')}
		>
			Na Curva
		</button>
		<button
			type="button"
			class="segmented__btn"
			class:segmented__btn--active={valuationMode === 'MARKET'}
			aria-pressed={valuationMode === 'MARKET'}
			onclick={() => (valuationMode = 'MARKET')}
		>
			A Mercado
		</button>
	</div>

	<p class="mode-note muted">
		{#if valuationMode === 'CURVE'}
			Indicadores evoluídos pela curva ANBIMA (252 d.u./ano).
		{:else if position.market}
			Marcação a mercado com PU de {isoToBrDate(position.market.date)}.
		{:else}
			Nenhuma marcação a mercado registrada até {isoToBrDate(asOfDate)}.
		{/if}
	</p>
</div>

<section class="kpi-grid">
	<!-- Row 1: Performance (mode-reactive) -->
	<article class="card kpi">
		<span class="kpi__label">
			Valor Atual (Bruto)
			<HelpTooltip
				label={valuationMode === 'CURVE'
					? 'Como é calculada a Marcação na Curva'
					: 'Como funciona a Marcação a Mercado'}
			>
				{#if valuationMode === 'CURVE'}
					Evolui cada lote pela taxa contratada em dias úteis ANBIMA (252 d.u./ano) e deduz o valor
					integral de cupons e amortizações na data do pagamento (método TIR/fluxo descontado).
					<br /><br />
					Em títulos com amortização, e que foram comprados no secundário, algumas corretoras abatem o
					saldo proporcionalmente ou pelo % do PU Par, gerando pequenas diferenças no cálculo.
				{:else}
					Multiplica a quantidade em aberto pelo último PU de mercado registrado até a data-base,
					deduzindo o IR regressivo estimado por lote.
				{/if}
			</HelpTooltip>
			{#if valuationMode === 'CURVE' && position.curve.isEstimated}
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
			{#if activeValuation.unitPrice}
				<span class="kpi__sub">
					<span class="muted">
						{activeValuation.unitPriceDate
							? `PU (${isoToBrDate(activeValuation.unitPriceDate)}):`
							: 'PU:'}
					</span>
					<span class="num">{formatPU(activeValuation.unitPrice)}</span>
				</span>
			{/if}
		{:else}
			<strong class="kpi__value muted">—</strong>
			<span class="kpi__sub muted">
				Nenhuma marcação registrada até {isoToBrDate(asOfDate)}.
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
			<HelpTooltip label="O que é a TIR (XIRR)">
				Taxa Interna de Retorno anualizada (base 365 dias corridos) considerando as datas e valores
				exatos de cada compra, cupom, amortização, venda e saldo atual.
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

	<!-- Row 2: Position & conceptual -->
	<article class="card kpi">
		<span class="kpi__label">Principal Restante</span>
		<strong class="kpi__value">
			<Money value={position.ledger.remainingCostBasis} />
		</strong>
		<span class="kpi__sub muted">
			Investido: <Money value={position.ledger.totalInvested} /> · Qtd:
			<span class="num">{formatQuantity(position.ledger.openQuantity)}</span>
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">Caixa Recebido (Líquido)</span>
		<strong class="kpi__value">
			<Money value={position.ledger.totalCashReceivedNet} />
		</strong>
		<span class="kpi__sub muted">
			Cupons: <Money value={position.ledger.totalCouponsNet} /> · Amortiz.:
			<Money value={position.ledger.totalAmortizationsNet} />
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">Lucro em Aberto</span>
		{#if activeValuation}
			<strong class="kpi__value">
				<Money value={activeValuation.unrealizedGain} signed />
			</strong>
			{#if position.market}
				<span class="kpi__sub">
					<span class="muted">Mercado vs. Curva:</span>
					<Money value={position.market.deltaVsCurve} signed />
					{#if position.market.deltaPercentVsCurve}
						(<Percent value={position.market.deltaPercentVsCurve} signed />)
					{/if}
				</span>
			{:else}
				<span class="kpi__sub muted">Sem marcação a mercado registrada.</span>
			{/if}
		{:else}
			<strong class="kpi__value muted">—</strong>
			<span class="kpi__sub muted">Sem marcação a mercado disponível.</span>
		{/if}
	</article>
</section>

{#if position.lots.length > 0}
	<section class="card lots-card">
		<h2>Lotes em Aberto (FIFO)</h2>
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Data Compra</th>
						<th class="num-right">Qtd</th>
						<th>Taxa do Lote</th>
						<th class="num-right">IR (Prazo)</th>
						<th class="num-right">Custo Restante</th>
						<th class="num-right">PU Custo</th>
						<th class="num-right">Curva (Bruto / Líq.)</th>
						<th class="num-right">Em Aberto (Curva)</th>
						<th class="num-right">Mercado (Bruto / Líq.)</th>
						<th class="num-right">Δ Mercado</th>
					</tr>
				</thead>
				<tbody>
					{#each position.lots as lot (lot.txId)}
						<tr>
							<td class="num">{isoToBrDate(lot.date)}</td>
							<td class="num num-right">{formatQuantity(lot.quantity)}</td>
							<td class="num">{formatIndexerRate(indexer, lot.rate)}</td>
							<td class="num num-right">
								<div><Percent value={lot.irRate} decimals={1} /></div>
								<div class="sub muted">{lot.daysHeld}d</div>
							</td>
							<td class="num num-right"><Money value={lot.costBasis} /></td>
							<td class="num num-right">{formatPU(lot.unitCost)}</td>
							<td class="num num-right">
								<div><Money value={lot.curveValue} /></div>
								<div class="sub muted">Líq.: <Money value={lot.netCurveValue} /></div>
							</td>
							<td class="num num-right">
								<Money value={lot.unrealizedGainCurve} signed />
							</td>
							<td class="num num-right">
								{#if lot.marketValue}
									<div><Money value={lot.marketValue} /></div>
									<div class="sub muted">Líq.: <Money value={lot.netMarketValue} /></div>
								{:else}
									—
								{/if}
							</td>
							<td class="num num-right">
								<Money value={lot.marketDeltaVsCurve} signed />
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.inline-link {
		color: inherit;
		margin-left: 0.35rem;
	}

	.kpi-grid {
		--kpi-min: 300px;
	}

	.lots-card {
		margin-bottom: 1.25rem;
	}

	h2 {
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}
</style>
