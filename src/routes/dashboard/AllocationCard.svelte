<script lang="ts">
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import { HUNDRED } from '#lib/finance/decimal';
	import type { DashboardAllocationSlice } from '#lib/server/portfolio/dashboard';

	interface Props {
		title: string;
		subtitle?: string;
		items: DashboardAllocationSlice[];
		emptyMessage?: string;
	}

	const { title, subtitle, items, emptyMessage = 'Nenhuma posição em aberto.' }: Props = $props();
</script>

<section class="card panel">
	<div class="head">
		<h2>{title}</h2>
		{#if subtitle}
			<span class="muted subtitle">{subtitle}</span>
		{/if}
	</div>

	{#if items.length === 0}
		<p class="muted empty">{emptyMessage}</p>
	{:else}
		<ul class="list">
			{#each items as item (item.key)}
				<li class="item">
					<div class="row">
						<div class="label">
							<strong>{item.label}</strong>
							<span class="badge">{item.assetCount}</span>
						</div>
						<div class="metrics num">
							<strong><Percent value={item.share} decimals={1} /></strong>
							<span class="muted">· <Money value={item.grossValue} /></span>
						</div>
					</div>
					<progress
						class="bar"
						max="100"
						value={Math.min(
							100,
							Math.max(2, item.share.times(HUNDRED).toDecimalPlaces(2).toNumber())
						)}
					></progress>
					<div class="net muted num">Líq.: <Money value={item.netValue} /></div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style lang="scss">
	@use 'tokens' as *;

	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;

		h2 {
			margin: 0;
			font-size: 1.05rem;
		}
	}

	.subtitle {
		font-size: 0.82rem;
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.item {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.88rem;
	}

	.label {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}

	.metrics {
		white-space: nowrap;
		font-size: 0.86rem;
	}

	.bar {
		appearance: none;
		display: block;
		height: 6px;
		width: 100%;
		border: none;
		border-radius: 999px;
		background: $surface-muted;
		overflow: hidden;

		&::-webkit-progress-bar {
			border-radius: 999px;
			background: $surface-muted;
		}

		&::-webkit-progress-value {
			border-radius: 999px;
			background: $tonal;
		}

		&::-moz-progress-bar {
			border-radius: 999px;
			background: $tonal;
		}
	}

	.net {
		font-size: 0.78rem;
		text-align: right;
	}

	.empty {
		margin: 0;
		font-size: 0.88rem;
	}
</style>
