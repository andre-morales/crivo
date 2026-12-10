<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface NavRailItem {
		id: string;
		href: string;
		label: string;
		icon: Component<{ size?: number }>;
		active: boolean;
		pinned?: 'bottom';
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

	const topItems = $derived(items.filter((item) => item.pinned !== 'bottom'));
	const bottomItems = $derived(items.filter((item) => item.pinned === 'bottom'));
</script>

{#if mobileOpen}
	<button type="button" class="backdrop" title="Fechar menu" onclick={onclosemobile}></button>
{/if}

<aside class={['rail', { expanded, 'mobile-open': mobileOpen }]}>
	<div class="head">
		<button
			type="button"
			class="btn btn--icon btn--lg toggle-btn"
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
			class="btn btn--icon btn--lg close-btn"
			title="Fechar menu"
			onclick={onclosemobile}
		>
			<X size={20} />
		</button>
	</div>

	{#snippet navLink(item: NavRailItem)}
		<a
			href={item.href}
			class={['link', { active: item.active }]}
			title={expanded ? undefined : item.label}
			onclick={onclosemobile}
		>
			<span class="icon">
				<item.icon size={20} />
			</span>
			<span class="label">{item.label}</span>
		</a>
	{/snippet}

	<nav class="nav">
		{#each topItems as item (item.id)}
			{@render navLink(item)}
		{/each}
	</nav>

	{#if bottomItems.length > 0}
		<nav class="nav bottom">
			{#each bottomItems as item (item.id)}
				{@render navLink(item)}
			{/each}
		</nav>
	{/if}
</aside>

<style lang="scss">
	@use 'tokens' as *;

	.backdrop {
		display: none;
	}

	.rail {
		position: sticky;
		top: 0;
		height: 100vh;
		width: 60px;
		flex-shrink: 0;
		background: $surface;
		border-right: 1px solid $border;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		transition: width 0.18s ease;

		&.expanded {
			width: 220px;

			.label {
				opacity: 1;
			}
		}
	}

	.head {
		height: 55px;
		padding: 0 10px;
		border-bottom: 1px solid $border;
		display: flex;
		align-items: center;
		justify-content: flex-start;
	}

	.close-btn {
		display: none;
	}

	.nav {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.65rem 8px;

		&.bottom {
			margin-top: auto;
			border-top: 1px solid $border;
		}
	}

	.link {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		height: 40px;
		padding: 0 11px;
		border-radius: $card-radius;
		color: $text-muted;
		font-size: 0.9rem;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		transition:
			background-color 0.12s ease 1ms,
			color 0.12s ease 1ms;

		&:hover {
			background: $surface-muted;
			color: $text;
		}

		&.active {
			background: $accent-soft;
			color: $accent;
		}
	}

	.icon {
		width: 20px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.label {
		opacity: 0;
		transition: opacity 0.12s ease;
	}

	@media (max-width: 768px) {
		.backdrop {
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

			&.mobile-open {
				transform: translateX(0);
				box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
			}
		}

		.head {
			justify-content: flex-end;
		}

		.toggle-btn {
			display: none;
		}

		.close-btn {
			display: inline-flex;
		}

		.label {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.rail,
		.label {
			transition: none;
		}
	}
</style>
