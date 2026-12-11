<script lang="ts">
	import type Decimal from 'decimal.js';
	import type { Snippet } from 'svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';

	interface XirrMetrics {
		xirrGross: Decimal | null;
		xirrNet: Decimal | null;
	}

	const {
		metrics,
		emptyMessage = 'Sem marcação a mercado disponível.',
		tooltip
	}: {
		metrics: XirrMetrics | null;
		emptyMessage?: string;
		tooltip?: Snippet;
	} = $props();
</script>

<article class="card kpi">
	<span class="kpi__label">
		TIR (XIRR) (Bruto)
		{#if tooltip}
			<HelpTooltip>
				{@render tooltip()}
			</HelpTooltip>
		{/if}
	</span>
	{#if metrics?.xirrGross}
		<strong class="kpi__value">
			<Percent value={metrics.xirrGross} signed suffix=" a.a." />
		</strong>
		<span class="kpi__sub">
			<span class="muted">Líquido:</span>
			<strong><Percent value={metrics.xirrNet} signed suffix=" a.a." /></strong>
		</span>
	{:else if !metrics}
		<strong class="kpi__value muted">—</strong>
		<span class="kpi__sub muted">{emptyMessage}</span>
	{:else}
		<strong class="kpi__value muted">—</strong>
		<span class="kpi__sub muted">
			Necessário ao menos 1 dia corrido entre os fluxos de caixa.
		</span>
	{/if}
</article>
