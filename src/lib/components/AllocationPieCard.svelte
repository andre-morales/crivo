<script lang="ts">
	import type { ChartConfiguration, TooltipItem } from 'chart.js';
	import ChartCanvas from '#lib/components/ChartCanvas.svelte';
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import { d, formatBRL, formatPercent, HUNDRED } from '#lib/finance/decimal';
	import type { SerializedAllocationSlice } from '#lib/server/portfolio/dashboard';
	import { getAllocationSliceColor } from '#lib/utils/chart';

	interface Props {
		title: string;
		subtitle?: string;
		items: SerializedAllocationSlice[];
		emptyMessage?: string;
	}

	const { title, subtitle, items, emptyMessage = 'Nenhuma posição em aberto.' }: Props = $props();

	const totalAssets = $derived(items.reduce((acc, item) => acc + item.assetCount, 0));

	const chartAriaLabel = $derived(
		`${title}: ${items.map((item) => `${item.label} ${formatPercent(item.share, 1)}`).join(', ')}`
	);

	const config = $derived<ChartConfiguration<'doughnut'>>({
		type: 'doughnut',
		data: {
			labels: items.map((item) => item.label),
			datasets: [
				{
					data: items.map((item) => d(item.share).times(HUNDRED).toDecimalPlaces(2).toNumber()),
					backgroundColor: items.map((item, idx) => getAllocationSliceColor(item.key, idx)),
					borderColor: '#ffffff',
					borderWidth: items.length > 1 ? 2 : 0,
					hoverOffset: 5
				}
			]
		},
		options: {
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
			<ChartCanvas {config} ariaLabel={chartAriaLabel} />
			<div class="pie-center" aria-hidden="true">
				<strong class="pie-center__value num">100%</strong>
				<span class="pie-center__label">{totalAssets} ativo(s)</span>
			</div>
		</div>

		<ul class="alloc-list">
			{#each items as item, idx (item.key)}
				<li class="alloc-item">
					<div class="alloc-row">
						<div class="alloc-label">
							<span class="legend-dot slice--{item.key} slice--idx-{idx % 6}" aria-hidden="true"
							></span>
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

<style>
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
		color: var(--text);
	}

	.pie-center__label {
		font-size: 0.74rem;
		color: var(--text-muted);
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
		width: 10px;
		height: 10px;
		border-radius: 999px;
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

	.slice--idx-0 {
		background-color: #1d4ed8;
	}
	.slice--idx-1 {
		background-color: #0d9488;
	}
	.slice--idx-2 {
		background-color: #d97706;
	}
	.slice--idx-3 {
		background-color: #7c3aed;
	}
	.slice--idx-4 {
		background-color: #db2777;
	}
	.slice--idx-5 {
		background-color: #475569;
	}

	.slice--IPCA_PLUS {
		background-color: #1d4ed8;
	}
	.slice--CDI_PCT {
		background-color: #0d9488;
	}
	.slice--PRE {
		background-color: #d97706;
	}
	.slice--CDI_PLUS {
		background-color: #7c3aed;
	}
	.slice--SELIC_PLUS {
		background-color: #0284c7;
	}

	.slice--RENDA_FIXA {
		background-color: #1d4ed8;
	}
	.slice--FII {
		background-color: #0d9488;
	}
	.slice--ETF {
		background-color: #7c3aed;
	}
	.slice--FUNDO {
		background-color: #d97706;
	}
	.slice--ACAO {
		background-color: #0284c7;
	}
</style>
