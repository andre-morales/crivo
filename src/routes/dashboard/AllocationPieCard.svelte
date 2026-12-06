<script lang="ts">
	import type { ChartData, ChartOptions, TooltipItem } from 'chart.js';
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import ChartCanvas from '#lib/components/ui/ChartCanvas.svelte';
	import { formatBRL, formatPercent, HUNDRED } from '#lib/finance/decimal';
	import type { DashboardAllocationSlice } from '#lib/server/portfolio/dashboard';
	import { getAllocationSliceColor } from '#lib/utils/chart';

	interface Props {
		title: string;
		subtitle?: string;
		items: DashboardAllocationSlice[];
		emptyMessage?: string;
	}

	const { title, subtitle, items, emptyMessage = 'Nenhuma posição em aberto.' }: Props = $props();

	const totalAssets = $derived(items.reduce((acc, item) => acc + item.assetCount, 0));

	const chartData = $derived<ChartData<'doughnut'>>({
		labels: items.map((item) => item.label),
		datasets: [
			{
				data: items.map((item) => item.share.times(HUNDRED).toDecimalPlaces(2).toNumber()),
				backgroundColor: items.map((item) => getAllocationSliceColor(item.key)),
				borderColor: '#ffffff',
				borderWidth: items.length > 1 ? 2 : 0,
				hoverOffset: 5
			}
		]
	});

	const chartOptions = $derived<ChartOptions<'doughnut'>>({
		responsive: true,
		maintainAspectRatio: false,
		layout: {
			padding: 8
		},
		cutout: '66%',
		animation: {
			duration: 260
		},
		plugins: {
			legend: {
				display: false
			},
			tooltip: {
				padding: 10,
				cornerRadius: 6,
				callbacks: {
					title: (tooltipItems: Array<TooltipItem<'doughnut'>>) => {
						if (tooltipItems.length === 0) return '';
						const slice = items[tooltipItems[0].dataIndex];
						return `${slice.label} (${formatPercent(slice.share, 1)})`;
					},
					label: (ctx: TooltipItem<'doughnut'>) => {
						const slice = items[ctx.dataIndex];
						return [
							` Bruto: ${formatBRL(slice.grossValue)}`,
							` Líq.: ${formatBRL(slice.netValue)}`
						];
					}
				}
			}
		}
	});
</script>

<section class="card alloc-card">
	<div class="alloc-head">
		<h2>{title}</h2>
		{#if subtitle}
			<span class="muted alloc-sub">{subtitle}</span>
		{/if}
	</div>

	{#if items.length === 0}
		<p class="muted empty">{emptyMessage}</p>
	{:else}
		<div class="pie-wrap">
			<ChartCanvas type="doughnut" data={chartData} options={chartOptions} />
			<div class="pie-center">
				<strong class="pie-center__value num">100%</strong>
				<span class="pie-center__label">{totalAssets} ativo(s)</span>
			</div>
		</div>

		<ul class="alloc-list">
			{#each items as item (item.key)}
				<li class="alloc-item">
					<div class="alloc-row">
						<div class="alloc-label">
							<svg class="legend-dot" viewBox="0 0 10 10" width="10" height="10">
								<circle cx="5" cy="5" r="5" fill={getAllocationSliceColor(item.key)} />
							</svg>
							<strong>{item.label}</strong>
							<span class="badge">{item.assetCount}</span>
						</div>
						<div class="alloc-metrics num">
							<strong><Percent value={item.share} decimals={1} /></strong>
							<span class="muted">· <Money value={item.grossValue} /></span>
						</div>
					</div>
					<div class="alloc-net muted num">Líq.: <Money value={item.netValue} /></div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style lang="scss">
	@use 'tokens' as *;

	.alloc-card {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.alloc-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.alloc-head h2 {
		margin: 0;
		font-size: 1.05rem;
	}

	.alloc-sub {
		font-size: 0.82rem;
	}

	.pie-wrap {
		position: relative;
		width: 100%;
		height: 196px;
		margin: 0.15rem auto;
	}

	.pie-center {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		pointer-events: none;
	}

	.pie-center__value {
		font-size: 1.1rem;
		line-height: 1.15;
		color: $text;
	}

	.pie-center__label {
		font-size: 0.74rem;
		color: $text-muted;
	}

	.alloc-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.alloc-item {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.alloc-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.88rem;
	}

	.alloc-label {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}

	.legend-dot {
		flex-shrink: 0;
	}

	.alloc-metrics {
		white-space: nowrap;
		font-size: 0.86rem;
	}

	.alloc-net {
		font-size: 0.78rem;
		text-align: right;
	}

	.empty {
		margin: 0;
		font-size: 0.88rem;
	}
</style>
