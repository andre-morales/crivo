<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Disclosure } from '#lib/utils/disclosure.svelte';

	const {
		disclosure,
		title,
		subtitle,
		children
	}: {
		disclosure: Disclosure;
		title: string;
		subtitle?: Snippet;
		children: Snippet;
	} = $props();
</script>

{#if disclosure.isOpen}
	<section class="card">
		<div class="collapsible-card__head">
			<div>
				<h2>{title}</h2>
				{#if subtitle}
					<p class="muted collapsible-card__subtitle">{@render subtitle()}</p>
				{/if}
			</div>

			{#if disclosure.canClose}
				<button
					class="btn btn--text btn--sm collapsible-card__close"
					type="button"
					onclick={disclosure.close}
				>
					Fechar
				</button>
			{/if}
		</div>

		{@render children()}
	</section>
{/if}

<style>
	.collapsible-card__head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		margin-bottom: 0.9rem;
	}

	.collapsible-card__head h2 {
		margin: 0;
		font-size: 1.1rem;
	}

	.collapsible-card__subtitle {
		margin: 0.25rem 0 0;
		font-size: 0.9rem;
	}

	.collapsible-card__close {
		flex-shrink: 0;
	}
</style>
