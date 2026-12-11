<script lang="ts">
	import type Decimal from 'decimal.js';
	import type { Snippet } from 'svelte';
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';

	interface TotalReturnMetrics {
		totalReturnGross: Decimal;
		totalReturnNet: Decimal;
		totalReturnPercentGross: Decimal | null;
		totalReturnPercentNet: Decimal | null;
	}

	const {
		metrics,
		emptyMessage = 'Sem marcação a mercado disponível.',
		tooltip
	}: {
		metrics: TotalReturnMetrics | null;
		emptyMessage?: string;
		tooltip?: Snippet;
	} = $props();
</script>

<article class="card kpi">
	<span class="kpi__label">
		Lucro Total (Bruto)
		{#if tooltip}
			<HelpTooltip>
				{@render tooltip()}
			</HelpTooltip>
		{/if}
	</span>
	{#if metrics}
		<div class="kpi__value-row">
			<strong class="kpi__value">
				<Money value={metrics.totalReturnGross} signed />
			</strong>
			{#if metrics.totalReturnPercentGross}
				<span class="kpi__value-pct">
					(<Percent value={metrics.totalReturnPercentGross} signed />)
				</span>
			{/if}
		</div>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong><Money value={metrics.totalReturnNet} signed /></strong>
			{#if metrics.totalReturnPercentNet}
				(<Percent value={metrics.totalReturnPercentNet} signed />)
			{/if}
		</span>
	{:else}
		<strong class="kpi__value muted">—</strong>
		<span class="kpi__sub muted">{emptyMessage}</span>
	{/if}
</article>
