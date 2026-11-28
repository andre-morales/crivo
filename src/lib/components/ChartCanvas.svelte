<script lang="ts" generics="TType extends ChartType = ChartType">
	import type { ChartData, ChartOptions, ChartType } from 'chart.js';
	import { untrack } from 'svelte';
	import { Chart, cloneChartData, syncChartData } from '#lib/utils/chart';

	interface Props {
		type: TType;
		data: ChartData<TType>;
		options?: ChartOptions<TType>;
	}

	const { type, data, options }: Props = $props();

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let chart: Chart<TType> | null = null;

	// Chart reconstruction effect. Ran only if `type` changes.
	$effect(() => {
		if (!canvasEl) return;

		const instance = new Chart<TType>(canvasEl, {
			type,
			data: cloneChartData(untrack(() => data)),
			options: untrack(() => options)
		});

		chart = instance;

		return () => {
			instance.destroy();
			if (chart === instance) {
				chart = null;
			}
		};
	});

	// Data updating effect. Ran when either data or option changes.
	$effect(() => {
		if (!chart) return;

		syncChartData(chart.data, data);
		chart.config.options = options;
		chart.update();
	});
</script>

<div class="chart-canvas">
	<canvas bind:this={canvasEl}></canvas>
</div>

<style>
	.chart-canvas {
		position: relative;
		width: 100%;
		height: 100%;
	}
</style>
