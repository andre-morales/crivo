<script lang="ts">
	import type { ChartConfiguration } from 'chart.js';
	import { Chart } from '#lib/utils/chart';

	interface Props {
		config: ChartConfiguration;
		ariaLabel: string;
	}

	const { config, ariaLabel }: Props = $props();

	let canvasEl = $state<HTMLCanvasElement | null>(null);

	$effect(() => {
		if (!canvasEl) return;
		const instance = new Chart(canvasEl, config);
		return () => {
			instance.destroy();
		};
	});
</script>

<div class="chart-canvas" role="img" aria-label={ariaLabel}>
	<canvas bind:this={canvasEl}></canvas>
</div>

<style>
	.chart-canvas {
		position: relative;
		width: 100%;
		height: 100%;
	}
</style>
