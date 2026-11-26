<script lang="ts">
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import type {
		SerializedFundPosition,
		SerializedVariablePosition
	} from '#lib/server/portfolio/assets';
	import { isoToBrDate } from '#lib/utils/date';

	const {
		kind,
		position
	}: {
		kind: 'VARIABLE' | 'FUNDO';
		position: SerializedVariablePosition | SerializedFundPosition;
	} = $props();

	const fundPos = $derived(kind === 'FUNDO' ? (position as SerializedFundPosition) : null);
</script>

<section class="kpi-grid">
	<article class="card kpi">
		<span class="kpi__label">
			{kind === 'FUNDO' ? 'Custo Restante (FIFO)' : 'Custo Restante (Preço Médio)'}
		</span>
		<strong class="kpi__value num">{position.remainingCostBasisFormatted}</strong>
		<span class="kpi__sub muted">
			PM: <span class="num">{position.averageCostFormatted}</span> · Qtd:
			<span class="num">{position.openQuantity}</span>
		</span>
		<span class="kpi__sub muted">
			Investido: <span class="num">{position.totalInvestedFormatted}</span>
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">
			Valor Atual (Bruto)
			{#if position.priceSource === 'COST_BASIS'}
				<span class="badge badge--warning">Custo</span>
			{/if}
		</span>
		<strong class="kpi__value num">{position.currentGrossValueFormatted}</strong>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong class="num">{position.currentNetValueFormatted}</strong>
			<span class="muted">· IR est.:</span>
			<span class="num">{position.estimatedIrFormatted}</span>
		</span>
		{#if position.hasMarketValuation && position.quoteDate && position.currentUnitPriceFormatted}
			<span class="kpi__sub muted">
				Cotação ({isoToBrDate(position.quoteDate)}):
				<span class="num">{position.currentUnitPriceFormatted}</span>
			</span>
		{:else if position.priceSource === 'COST_BASIS'}
			<span class="kpi__sub muted">Sem cotação registrada; avaliado a preço médio.</span>
		{/if}
	</article>

	<article class="card kpi">
		<span class="kpi__label">Lucro em Aberto</span>
		<strong
			class="kpi__value num"
			class:positive={position.unrealizedGainSign > 0}
			class:negative={position.unrealizedGainSign < 0}
		>
			{position.unrealizedGainFormatted}
		</strong>
		<span class="kpi__sub muted">
			{#if position.unrealizedGainPercentFormatted}
				<span
					class="num"
					class:positive={position.unrealizedGainSign > 0}
					class:negative={position.unrealizedGainSign < 0}
				>
					{position.unrealizedGainPercentFormatted}
				</span>
				·
			{/if}
			Alíquota IR: <span class="num">{position.irRateFormatted}</span>
		</span>
		{#if fundPos}
			<span class="kpi__sub muted">
				Come-cotas pago: <span class="num">{fundPos.totalTaxAlreadyPaidFormatted}</span>
			</span>
		{/if}
	</article>

	<article class="card kpi">
		<span class="kpi__label">Caixa Recebido (Líquido)</span>
		<strong class="kpi__value num">{position.totalCashReceivedNetFormatted}</strong>
		<span class="kpi__sub muted">
			Proventos: <span class="num">{position.totalDividendsNetFormatted}</span>
			{#if position.totalJcpNetFormatted !== 'R$ 0,00'}
				· JCP: <span class="num">{position.totalJcpNetFormatted}</span>
			{/if}
		</span>
		<span class="kpi__sub muted">
			Amortiz.: <span class="num">{position.totalAmortizationsNetFormatted}</span>
			{#if position.totalSalesNetFormatted !== 'R$ 0,00'}
				· Vendas: <span class="num">{position.totalSalesNetFormatted}</span>
			{/if}
		</span>
	</article>

	<article class="card kpi">
		<span class="kpi__label">
			Lucro Total & TIR
			<HelpTooltip label="Como é calculado o Lucro Total e TIR">
				Soma valor atual, proventos, amortizações e vendas líquidas menos o total investido
				(incluindo taxas de corretagem). A TIR (XIRR) anualiza os fluxos em base 365 dias corridos.
			</HelpTooltip>
		</span>
		<strong
			class="kpi__value num"
			class:positive={position.totalReturnGrossSign > 0}
			class:negative={position.totalReturnGrossSign < 0}
		>
			{position.totalReturnGrossFormatted}
		</strong>
		<span class="kpi__sub">
			{#if position.totalReturnPercentGrossFormatted}
				<span
					class="num"
					class:positive={position.totalReturnGrossSign > 0}
					class:negative={position.totalReturnGrossSign < 0}
				>
					{position.totalReturnPercentGrossFormatted}
				</span>
				<span class="muted">bruto · Líq.:</span>
			{:else}
				<span class="muted">Líquido:</span>
			{/if}
			<span
				class="num"
				class:positive={position.totalReturnNetSign > 0}
				class:negative={position.totalReturnNetSign < 0}
			>
				{position.totalReturnNetFormatted}
			</span>
		</span>
		{#if position.xirrGrossFormatted}
			<span class="kpi__sub">
				<span class="muted">TIR:</span>
				<span
					class="num"
					class:positive={(position.xirrGrossSign ?? 0) > 0}
					class:negative={(position.xirrGrossSign ?? 0) < 0}
				>
					{position.xirrGrossFormatted} a.a.
				</span>
				<span class="muted">· Líq.:</span>
				<span
					class="num"
					class:positive={(position.xirrNetSign ?? 0) > 0}
					class:negative={(position.xirrNetSign ?? 0) < 0}
				>
					{position.xirrNetFormatted}
				</span>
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
							<td class="num num-right">{lot.quantity}</td>
							<td class="num num-right">
								<div>{lot.irRateFormatted}</div>
								<div class="sub muted">{lot.daysHeld}d</div>
							</td>
							<td class="num num-right">{lot.costBasisFormatted}</td>
							<td class="num num-right">{lot.unitCostFormatted}</td>
							<td class="num num-right muted">{lot.taxAlreadyPaidFormatted}</td>
							<td class="num num-right">
								<div>{lot.currentValueFormatted}</div>
								<div class="sub muted">Líq.: {lot.netValueFormatted}</div>
							</td>
							<td
								class="num num-right"
								class:positive={lot.unrealizedGainSign > 0}
								class:negative={lot.unrealizedGainSign < 0}
							>
								{lot.unrealizedGainFormatted}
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
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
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
