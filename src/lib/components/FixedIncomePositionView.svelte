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

<!-- KPI Grid: Curva vs Mercado & Amortization-safe Returns -->
<section class="kpi-grid">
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
		<span class="kpi__label">
			Marcação na Curva (Bruto)
			<HelpTooltip label="Como é calculada a Marcação na Curva">
				Evolui cada lote pela taxa contratada em dias úteis ANBIMA (252 d.u./ano) e deduz o valor
				integral de cupons e amortizações na data do pagamento (método TIR/fluxo descontado).
				<br /><br />
				Em títulos com amortização, e que foram comprados no secundário, algumas corretoras abatem o saldo
				proporcionalmente ou pelo % do PU Par, gerando pequenas diferenças no cálculo.
			</HelpTooltip>
			{#if position.curve.isEstimated}
				<span class="badge badge--warning">Estimado</span>
			{/if}
		</span>
		<strong class="kpi__value"><Money value={position.curve.totalCurveValue} /></strong>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong><Money value={position.netCurveValue} /></strong>
			<span class="muted">· IR est.:</span>
			<Money value={position.estimatedIrCurve} />
		</span>
		<span class="kpi__sub">
			{#if position.curveUnitPrice}
				<span class="muted">PU:</span>
				<span class="num">{formatPU(position.curveUnitPrice)}</span> ·
			{/if}
			<span class="muted">Em aberto:</span>
			<Money value={position.unrealizedGainCurve} signed />
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">Marcação a Mercado (Bruto)</span>
		{#if position.market}
			<strong class="kpi__value"><Money value={position.market.totalValue} /></strong>
			<span class="kpi__sub">
				<span class="muted">Líquido:</span>
				<strong><Money value={position.market.netValue} /></strong>
				<span class="muted">· IR est.:</span>
				<Money value={position.market.estimatedIr} />
			</span>
			<span class="kpi__sub">
				<span class="muted">PU ({isoToBrDate(position.market.date)}):</span>
				<span class="num">{formatPU(position.market.unitPrice)}</span>
			</span>
			<span class="kpi__sub">
				<span class="muted">vs. Curva:</span>
				<Money value={position.market.deltaVsCurve} signed />
				{#if position.market.deltaPercentVsCurve}
					(<Percent value={position.market.deltaPercentVsCurve} signed />)
				{/if}
			</span>
		{:else}
			<strong class="kpi__value muted">—</strong>
			<span class="kpi__sub muted">
				Nenhuma marcação registrada até {isoToBrDate(asOfDate)}.
			</span>
		{/if}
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
		<span class="kpi__label">Lucro Total (Curva)</span>
		<strong class="kpi__value">
			<Money value={position.totalReturnCurve} signed />
		</strong>
		<span class="kpi__sub">
			{#if position.totalReturnPercentCurve}
				<Percent value={position.totalReturnPercentCurve} signed />
				<span class="muted">bruto · Líq.:</span>
			{:else}
				<span class="muted">Líquido:</span>
			{/if}
			<Money value={position.netTotalReturnCurve} signed />
			{#if position.netTotalReturnPercentCurve}
				(<Percent value={position.netTotalReturnPercentCurve} signed />)
			{/if}
		</span>
		{#if position.market}
			<span class="kpi__sub">
				<span class="muted">A Mercado:</span>
				<Money value={position.market.totalReturn} signed />
				<span class="muted">· Líq.:</span>
				<Money value={position.market.netTotalReturn} signed />
			</span>
		{/if}
	</article>

	<article class="card kpi">
		<span class="kpi__label">
			TIR (XIRR) — Curva
			<HelpTooltip label="O que é a TIR (XIRR)">
				Taxa Interna de Retorno anualizada (base 365 dias corridos) considerando as datas e valores
				exatos de cada compra, cupom, amortização, venda e saldo atual.
			</HelpTooltip>
		</span>
		{#if position.xirrCurveGross}
			<strong class="kpi__value">
				<Percent value={position.xirrCurveGross} signed suffix=" a.a." />
			</strong>
			<span class="kpi__sub">
				<span class="muted">Líquido:</span>
				<Percent value={position.xirrCurveNet} signed suffix=" a.a." />
			</span>
			{#if position.market?.xirrGross}
				<span class="kpi__sub">
					<span class="muted">A Mercado:</span>
					<Percent value={position.market.xirrGross} signed />
					<span class="muted">· Líq.:</span>
					<Percent value={position.market.xirrNet} signed />
				</span>
			{/if}
		{:else}
			<strong class="kpi__value muted">—</strong>
			<span class="kpi__sub muted">
				Necessário ao menos 1 dia corrido entre os fluxos de caixa.
			</span>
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

	.lots-card {
		margin-bottom: 1.25rem;
	}

	h2 {
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}
</style>
