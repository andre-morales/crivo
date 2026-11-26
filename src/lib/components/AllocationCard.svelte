<script lang="ts">
	import Money from '#lib/components/Money.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import { d, HUNDRED } from '#lib/finance/decimal';
	import type { SerializedAllocationSlice } from '#lib/server/portfolio/dashboard';

	interface Props {
		title: string;
		subtitle?: string;
		items: SerializedAllocationSlice[];
		emptyMessage?: string;
	}

	const { title, subtitle, items, emptyMessage = 'Nenhuma posição em aberto.' }: Props = $props();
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
		<ul class="alloc-list">
			{#each items as item (item.key)}
				<li class="alloc-item">
					<div class="alloc-row">
						<div class="alloc-label">
							<strong>{item.label}</strong>
							<span class="badge">{item.assetCount}</span>
						</div>
						<div class="alloc-metrics num">
							<strong><Percent value={item.share} decimals={1} /></strong>
							<span class="muted">· <Money value={item.grossValue} /></span>
						</div>
					</div>
					<progress
						class="alloc-bar"
						max="100"
						value={Math.min(
							100,
							Math.max(2, d(item.share).times(HUNDRED).toDecimalPlaces(2).toNumber())
						)}
						aria-hidden="true"
					></progress>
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

	.alloc-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.alloc-item {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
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

	.alloc-metrics {
		white-space: nowrap;
		font-size: 0.86rem;
	}

	.alloc-bar {
		appearance: none;
		display: block;
		height: 6px;
		width: 100%;
		border: none;
		border-radius: 999px;
		background: var(--surface-muted);
		overflow: hidden;
	}

	.alloc-bar::-webkit-progress-bar {
		border-radius: 999px;
		background: var(--surface-muted);
	}

	.alloc-bar::-webkit-progress-value {
		border-radius: 999px;
		background: var(--accent);
	}

	.alloc-bar::-moz-progress-bar {
		border-radius: 999px;
		background: var(--accent);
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
