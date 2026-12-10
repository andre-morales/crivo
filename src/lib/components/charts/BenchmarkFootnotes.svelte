<script lang="ts">
	import type { BenchmarkSeriesResult } from '#lib/finance/benchmarks';
	import { formatMonthYear } from '#lib/utils/performance-chart';

	interface Props {
		benchmarks: readonly BenchmarkSeriesResult[];
		showNetNote?: boolean;
	}

	const { benchmarks, showNetNote = false }: Props = $props();

	const ipcaBench = $derived(benchmarks.find((b) => b.id === 'IPCA' && b.isEstimated) ?? null);
	const otherEstimated = $derived(benchmarks.filter((b) => b.id !== 'IPCA' && b.isEstimated));
</script>

{#if ipcaBench}
	<p class="chart-card__footnote muted">
		<span class="estimated-mark">~</span>
		{ipcaBench.dataAvailableUntil
			? `IPCA oficial até ${formatMonthYear(ipcaBench.dataAvailableUntil)}; período seguinte extrapolado pela premissa em `
			: 'IPCA extrapolado pela premissa em '}
		<a href="/investments/settings" class="inline-link">Configurações</a>.
	</p>
{/if}

{#if otherEstimated.length > 0}
	<p class="chart-card__footnote muted">
		<span class="estimated-mark">~</span>
		{otherEstimated.map((b) => b.label).join(', ')}: cobertura parcial no período (dias anteriores
		ao início da série ou após a última atualização em
		<a href="/investments/settings" class="inline-link">Configurações</a> mantidos constantes).
	</p>
{/if}

{#if showNetNote}
	<p class="chart-card__footnote muted">
		No modo Líquido, a carteira considera o IR estimado e os benchmarks simulam retornos brutos.
	</p>
{/if}
