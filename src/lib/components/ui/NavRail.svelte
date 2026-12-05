<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface NavRailItem {
		id: string;
		href: string;
		label: string;
		icon: Component<{ size?: number }>;
		active: boolean;
	}
</script>

<script lang="ts">
	import { PanelLeftClose, PanelLeftOpen, X } from '@lucide/svelte';

	interface Props {
		items: NavRailItem[];
		expanded: boolean;
		mobileOpen: boolean;
		ontoggle: () => void;
		onclosemobile: () => void;
	}

	const { items, expanded, mobileOpen, ontoggle, onclosemobile }: Props = $props();
</script>

{#if mobileOpen}
	<button type="button" class="rail-backdrop" title="Fechar menu" onclick={onclosemobile}></button>
{/if}

<aside class="rail" class:rail--expanded={expanded} class:rail--mobile-open={mobileOpen}>
	<div class="rail__head">
		<button
			type="button"
			class="rail__icon-btn rail__toggle-btn"
			title={expanded ? 'Recolher menu' : 'Expandir menu'}
			onclick={ontoggle}
		>
			{#if expanded}
				<PanelLeftClose size={20} />
			{:else}
				<PanelLeftOpen size={20} />
			{/if}
		</button>

		<button
			type="button"
			class="rail__icon-btn rail__close-btn"
			title="Fechar menu"
			onclick={onclosemobile}
		>
			<X size={20} />
		</button>
	</div>

	<nav class="rail__nav">
		{#each items as item (item.id)}
			<a
				href={item.href}
				class="rail__link"
				class:rail__link--active={item.active}
				title={expanded ? undefined : item.label}
				onclick={onclosemobile}
			>
				<span class="rail__icon">
					<item.icon size={20} />
				</span>
				<span class="rail__label">{item.label}</span>
			</a>
		{/each}
	</nav>
</aside>

<style>
	.rail-backdrop {
		display: none;
	}

	.rail {
		position: sticky;
		top: 0;
		height: 100vh;
		width: 60px;
		flex-shrink: 0;
		background: var(--surface);
		border-right: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		transition: width 0.18s ease;
	}

	.rail--expanded {
		width: 220px;
	}

	.rail__head {
		height: 55px;
		padding: 0 10px;
		border-bottom: 1px solid var(--border);
		display: flex;
		align-items: center;
		justify-content: flex-start;
	}

	.rail__icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 38px;
		height: 38px;
		padding: 0;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}

	.rail__icon-btn:hover {
		background: var(--surface-muted);
		color: var(--text);
	}

	.rail__close-btn {
		display: none;
	}

	.rail__nav {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.65rem 8px;
	}

	.rail__link {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		height: 40px;
		padding: 0 11px;
		border-radius: var(--radius);
		color: var(--text-muted);
		font-size: 0.9rem;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		transition:
			background-color 0.12s ease 1ms,
			color 0.12s ease 1ms;
	}

	.rail__link:hover {
		background: var(--surface-muted);
		color: var(--text);
	}

	.rail__link--active {
		background: var(--accent-soft);
		color: var(--accent);
	}

	.rail__icon {
		width: 20px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.rail__label {
		opacity: 0;
		transition: opacity 0.12s ease;
	}

	.rail--expanded .rail__label {
		opacity: 1;
	}

	@media (max-width: 768px) {
		.rail-backdrop {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 39;
			background: rgba(0, 0, 0, 0.35);
			border: none;
			padding: 0;
		}

		.rail {
			position: fixed;
			inset: 0 auto 0 0;
			z-index: 40;
			width: 240px;
			transform: translateX(-100%);
			transition: transform 0.2s ease;
		}

		.rail--mobile-open {
			transform: translateX(0);
			box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
		}

		.rail__head {
			justify-content: flex-end;
		}

		.rail__toggle-btn {
			display: none;
		}

		.rail__close-btn {
			display: inline-flex;
		}

		.rail__label {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.rail,
		.rail__label {
			transition: none;
		}
	}
</style>
