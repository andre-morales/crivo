<script lang="ts">
	import DateInput from '#lib/components/DateInput.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import type { SerializedProjectionSummary } from '#lib/server/portfolio/fixed-income';
	import { isoToBrDate } from '#lib/utils/date';

	interface Props {
		projection: SerializedProjectionSummary | null;
		asOfDate: string;
		hasCustomAsOf: boolean;
		projectionTargetDate: string | null;
		maturityDate: string | null;
		isCustomProjectionTarget: boolean;
	}

	const {
		projection,
		asOfDate,
		hasCustomAsOf,
		projectionTargetDate,
		maturityDate,
		isCustomProjectionTarget
	}: Props = $props();

	const resetHref = $derived(hasCustomAsOf ? `?asOf=${asOfDate}` : '?');
</script>

<section class="card">
	<div class="proj-head">
		<div>
			<h2 class="proj-title">
				Projeção na Curva
				<HelpTooltip label="Como funciona a projeção">
					Projeta o saldo atual na curva em dias úteis ANBIMA (252 d.u./ano) usando as premissas
					macro globais e recalcula o IR regressivo de cada lote para a data-alvo.
					<br /><br />
					Não modela cupons ou amortizações futuras intermediárias; em títulos sem vencimento definido,
					informe uma data-alvo ao lado.
				</HelpTooltip>
			</h2>
			{#if projection}
				<p class="muted proj-sub">
					Horizonte: <span class="num">{projection.businessDays} d.u.</span>
					(<span class="num">{projection.calendarDays}</span> dias corridos) ·
					{#if projection.assumedIndexLabel}
						Premissa: <strong class="num">{projection.assumedIndexLabel}</strong>
						<a href="/settings" class="inline-link">Editar premissas →</a>
					{:else}
						Taxa prefixada contratada (independe de premissas macro).
					{/if}
				</p>
			{/if}
		</div>

		<form method="GET" class="proj-form">
			{#if hasCustomAsOf}
				<input type="hidden" name="asOf" value={asOfDate} />
			{/if}
			<label class="field">
				<span>Data-alvo</span>
				<div class="proj-controls">
					<div class="proj-input">
						<DateInput name="projectTo" value={projectionTargetDate ?? ''} required />
					</div>
					<button class="btn btn--outlined" type="submit">Projetar</button>
					{#if isCustomProjectionTarget && maturityDate}
						<a href={resetHref} class="btn btn--text">Vencimento</a>
					{/if}
				</div>
			</label>
		</form>
	</div>

	{#if projection}
		<div class="proj-grid">
			<article class="proj-kpi">
				<span class="proj-kpi__label">Valor Projetado (Bruto)</span>
				<strong class="proj-kpi__value num">{projection.projectedGrossValueFormatted}</strong>
				<span class="proj-kpi__sub muted">
					{#if projection.projectedUnitPriceFormatted}
						PU proj.: <span class="num">{projection.projectedUnitPriceFormatted}</span>
					{/if}
					{#if projection.projectedUnitPriceFormatted && projection.effectiveAnnualRateFormatted}
						·
					{/if}
					{#if projection.effectiveAnnualRateFormatted}
						Taxa ef.: <span class="num">{projection.effectiveAnnualRateFormatted} a.a.</span>
					{/if}
				</span>
			</article>

			<article class="proj-kpi">
				<span class="proj-kpi__label">Valor Projetado (Líquido)</span>
				<strong class="proj-kpi__value num">{projection.projectedNetValueFormatted}</strong>
				<span class="proj-kpi__sub muted">
					IR est.: <span class="num">{projection.projectedEstimatedIrFormatted}</span>
					{#if projection.lots.length === 1}
						<span class="num">
							({projection.lots[0].irRateAtTargetFormatted} · {projection.lots[0]
								.daysHeldAtTarget}d)
						</span>
					{/if}
				</span>
			</article>

			<article class="proj-kpi">
				<span class="proj-kpi__label">Crescimento até a Data-alvo</span>
				<strong
					class="proj-kpi__value num"
					class:positive={projection.projectedAdditionalGrossGainSign > 0}
					class:negative={projection.projectedAdditionalGrossGainSign < 0}
				>
					{projection.projectedAdditionalGrossGainFormatted}
				</strong>
				<span class="proj-kpi__sub muted num">
					{isoToBrDate(projection.asOfDate)} → {isoToBrDate(projection.targetDate)}
				</span>
			</article>

			<article class="proj-kpi">
				<span class="proj-kpi__label">Lucro Total Projetado</span>
				<strong
					class="proj-kpi__value num"
					class:positive={projection.projectedTotalReturnGrossSign > 0}
					class:negative={projection.projectedTotalReturnGrossSign < 0}
				>
					{projection.projectedTotalReturnGrossFormatted}
				</strong>
				<span class="proj-kpi__sub">
					{#if projection.projectedTotalReturnPercentGrossFormatted}
						<span
							class="num"
							class:positive={projection.projectedTotalReturnGrossSign > 0}
							class:negative={projection.projectedTotalReturnGrossSign < 0}
						>
							{projection.projectedTotalReturnPercentGrossFormatted}
						</span>
						<span class="muted">bruto · Líq.:</span>
					{:else}
						<span class="muted">Líquido:</span>
					{/if}
					<span
						class="num"
						class:positive={projection.projectedTotalReturnNetSign > 0}
						class:negative={projection.projectedTotalReturnNetSign < 0}
					>
						{projection.projectedTotalReturnNetFormatted}
						{#if projection.projectedTotalReturnPercentNetFormatted}
							({projection.projectedTotalReturnPercentNetFormatted})
						{/if}
					</span>
				</span>
			</article>
		</div>

		{#if projection.lots.length > 1}
			<div class="proj-lots">
				<h3>Projeção por Lote na Data-alvo</h3>
				<div class="table-wrap">
					<table class="table">
						<thead>
							<tr>
								<th>Data Compra</th>
								<th>Taxa</th>
								<th class="num-right">Taxa Efetiva</th>
								<th class="num-right">IR na Data-alvo</th>
								<th class="num-right">Projetado (Bruto)</th>
								<th class="num-right">IR Est.</th>
								<th class="num-right">Projetado (Líquido)</th>
							</tr>
						</thead>
						<tbody>
							{#each projection.lots as lot (lot.txId)}
								<tr>
									<td class="num">{isoToBrDate(lot.date)}</td>
									<td class="num">{lot.rateFormatted}</td>
									<td class="num num-right">{lot.effectiveAnnualRateFormatted} a.a.</td>
									<td class="num num-right">
										<div>{lot.irRateAtTargetFormatted}</div>
										<div class="sub muted">{lot.daysHeldAtTarget}d</div>
									</td>
									<td class="num num-right">{lot.projectedGrossValueFormatted}</td>
									<td class="num num-right muted">{lot.projectedEstimatedIrFormatted}</td>
									<td class="num num-right">{lot.projectedNetValueFormatted}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		{/if}
	{:else if !projectionTargetDate}
		<p class="muted empty">
			Este título não possui data de vencimento cadastrada. Informe uma data-alvo acima para simular
			o valor projetado.
		</p>
	{:else}
		<p class="muted empty">
			A data-alvo (<span class="num">{isoToBrDate(projectionTargetDate)}</span>) é igual ou anterior
			à data-base (<span class="num">{isoToBrDate(asOfDate)}</span>). Informe uma data futura para
			projetar.
		</p>
	{/if}
</section>

<style>
	.proj-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.proj-title {
		margin: 0 0 0.3rem;
		font-size: 1.1rem;
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.proj-sub {
		margin: 0;
		font-size: 0.88rem;
	}

	.inline-link {
		color: var(--accent);
		text-decoration: underline;
		font-weight: 600;
		margin-left: 0.35rem;
	}

	.proj-controls {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		flex-wrap: wrap;
	}

	.proj-input {
		width: 145px;
	}

	.proj-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 0.9rem;
	}

	.proj-kpi {
		display: flex;
		flex-direction: column;
		gap: 0.28rem;
		padding: 0.85rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface-muted);
	}

	.proj-kpi__label {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.proj-kpi__value {
		font-size: 1.18rem;
		line-height: 1.25;
	}

	.proj-kpi__sub {
		font-size: 0.8rem;
	}

	.proj-lots {
		border-top: 1px solid var(--border);
		margin-top: 1.15rem;
		padding-top: 0.9rem;
	}

	.proj-lots h3 {
		margin: 0 0 0.5rem;
		font-size: 0.95rem;
		color: var(--text-muted);
	}

	.empty {
		margin: 0;
		font-size: 0.9rem;
	}
</style>
