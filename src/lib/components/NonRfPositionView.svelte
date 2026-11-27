<script lang="ts">
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import { formatPU, formatQuantity, ZERO } from '#lib/finance/decimal';
	import type { FundPositionSummary } from '#lib/finance/funds/position';
	import type { VariableIncomePositionSummary } from '#lib/finance/variable-income/position';
	import { isoToBrDate } from '#lib/utils/date';

	const {
		kind,
		position
	}: {
		kind: 'VARIABLE' | 'FUNDO';
		position: VariableIncomePositionSummary | FundPositionSummary;
	} = $props();

	const fundPos = $derived(kind === 'FUNDO' ? (position as FundPositionSummary) : null);
	const varPos = $derived(kind === 'VARIABLE' ? (position as VariableIncomePositionSummary) : null);
</script>

<section class="kpi-grid">
	<!-- Row 1: Performance -->
	<article class="card kpi">
		<span class="kpi__label">
			Valor Atual (Bruto)
			{#if position.priceSource === 'COST_BASIS'}
				<span class="badge badge--warning">Custo</span>
			{/if}
		</span>
		<strong class="kpi__value"><Money value={position.currentGrossValue} /></strong>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong><Money value={position.currentNetValue} /></strong>
			<span class="muted">· IR est.:</span>
			<Money value={position.estimatedIr} />
		</span>
		{#if position.hasMarketValuation && position.quoteDate && position.currentUnitPrice}
			<span class="kpi__sub muted">
				Cotação ({isoToBrDate(position.quoteDate)}):
				<span class="num">
					{formatPU(position.currentUnitPrice, kind === 'FUNDO' ? 6 : 4)}
				</span>
			</span>
		{:else if position.priceSource === 'COST_BASIS'}
			<span class="kpi__sub muted">Sem cotação registrada; avaliado a preço médio.</span>
		{/if}
	</article>

	<article class="card kpi">
		<span class="kpi__label">
			Lucro Total (Bruto)
			<HelpTooltip label="Como é calculado o Lucro Total">
				Soma valor atual, proventos, amortizações e vendas líquidas menos o total investido
				(incluindo taxas de corretagem).
			</HelpTooltip>
		</span>
		<div class="kpi__value-row">
			<strong class="kpi__value">
				<Money value={position.totalReturnGross} signed />
			</strong>
			{#if position.totalReturnPercentGross}
				<span class="kpi__value-pct">
					(<Percent value={position.totalReturnPercentGross} signed />)
				</span>
			{/if}
		</div>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong><Money value={position.totalReturnNet} signed /></strong>
			{#if position.totalReturnPercentNet}
				(<Percent value={position.totalReturnPercentNet} signed />)
			{/if}
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">
			TIR (XIRR) (Bruto)
			<HelpTooltip label="O que é a TIR (XIRR)">
				Taxa Interna de Retorno anualizada (base 365 dias corridos) considerando as datas e valores
				exatos de cada aplicação, provento, amortização, venda e saldo atual.
			</HelpTooltip>
		</span>
		{#if position.xirrGross}
			<strong class="kpi__value">
				<Percent value={position.xirrGross} signed suffix=" a.a." />
			</strong>
			<span class="kpi__sub">
				<span class="muted">Líquido:</span>
				<strong><Percent value={position.xirrNet} signed suffix=" a.a." /></strong>
			</span>
		{:else}
			<strong class="kpi__value muted">—</strong>
			<span class="kpi__sub muted">
				Necessário ao menos 1 dia corrido entre os fluxos de caixa.
			</span>
		{/if}
	</article>

	<!-- Row 2: Position & conceptual -->
	<article class="card kpi">
		<span class="kpi__label">
			{kind === 'FUNDO' ? 'Custo Restante (FIFO)' : 'Custo Restante (Preço Médio)'}
		</span>
		<strong class="kpi__value"><Money value={position.ledger.remainingCostBasis} /></strong>
		<span class="kpi__sub muted">
			PM: <span class="num">{formatPU(position.averageCost, 4)}</span> · Qtd:
			<span class="num">{formatQuantity(position.ledger.openQuantity)}</span>
		</span>
		<span class="kpi__sub muted">
			Investido: <Money value={position.ledger.totalInvested} />
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">Caixa Recebido (Líquido)</span>
		<strong class="kpi__value"><Money value={position.ledger.totalCashReceivedNet} /></strong>
		<span class="kpi__sub muted">
			Proventos: <Money value={position.ledger.totalDividendsNet} />
			{#if position.ledger.totalJcpNet.gt(ZERO)}
				· JCP: <Money value={position.ledger.totalJcpNet} />
			{/if}
		</span>
		<span class="kpi__sub muted">
			Amortiz.: <Money value={position.ledger.totalAmortizationsNet} />
			{#if position.ledger.totalSalesNet.gt(ZERO)}
				· Vendas: <Money value={position.ledger.totalSalesNet} />
			{/if}
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">Lucro em Aberto</span>
		<strong class="kpi__value">
			<Money value={position.unrealizedGain} signed />
		</strong>
		<span class="kpi__sub muted">
			{#if position.unrealizedGainPercent}
				<Percent value={position.unrealizedGainPercent} signed />
				·
			{/if}
			Alíquota IR:
			{#if varPos}
				<Percent value={varPos.irRate} decimals={1} />
			{:else if fundPos?.lots.length === 1}
				<Percent value={fundPos.lots[0].irRate} decimals={1} />
			{:else}
				<span class="num">Por lote</span>
			{/if}
		</span>
		{#if fundPos}
			<span class="kpi__sub muted">
				Come-cotas pago: <Money value={fundPos.totalTaxAlreadyPaid} />
			</span>
		{/if}
	</article>
</section>

{#if fundPos && fundPos.lots.length > 0}
	<section class="card lots-card">
		<h2>Lotes em Aberto (FIFO)</h2>
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Data Aplicação</th>
						<th class="num-right">Cotas</th>
						<th class="num-right">IR (Prazo)</th>
						<th class="num-right">Custo Restante</th>
						<th class="num-right">Cota Custo</th>
						<th class="num-right">Come-Cotas Pago</th>
						<th class="num-right">Valor (Bruto / Líq.)</th>
						<th class="num-right">Em Aberto</th>
					</tr>
				</thead>
				<tbody>
					{#each fundPos.lots as lot (lot.txId)}
						<tr>
							<td class="num">{isoToBrDate(lot.date)}</td>
							<td class="num num-right">{formatQuantity(lot.quantity)}</td>
							<td class="num num-right">
								<div><Percent value={lot.irRate} decimals={1} /></div>
								<div class="sub muted">{lot.daysHeld}d</div>
							</td>
							<td class="num num-right"><Money value={lot.costBasis} /></td>
							<td class="num num-right">{formatPU(lot.unitCost, 6)}</td>
							<td class="num num-right muted"><Money value={lot.taxAlreadyPaid} /></td>
							<td class="num num-right">
								<div><Money value={lot.currentValue} /></div>
								<div class="sub muted">Líq.: <Money value={lot.netValue} /></div>
							</td>
							<td class="num num-right">
								<Money value={lot.unrealizedGain} signed />
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.kpi-grid {
		--kpi-min: 300px;
	}

	.lots-card {
		margin-bottom: 1.25rem;
	}

	.lots-card h2 {
		margin: 0 0 0.75rem;
		font-size: 1.1rem;
	}

	.sub {
		font-size: 0.78rem;
		margin-top: 0.1rem;
	}
</style>
