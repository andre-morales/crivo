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
		<div class="head">
			<div>
				<h2>{title}</h2>
				{#if subtitle}
					<p class="muted subtitle">{@render subtitle()}</p>
				{/if}
			</div>

			{#if disclosure.canClose}
				<button class="btn btn--text btn--sm close" type="button" onclick={disclosure.close}>
					Fechar
				</button>
			{/if}
		</div>

		{@render children()}
	</section>
{/if}

<style lang="scss">
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		margin-bottom: 0.9rem;

		h2 {
			margin: 0;
			font-size: 1.1rem;
		}
	}

	.subtitle {
		margin: 0.25rem 0 0;
		font-size: 0.9rem;
	}

	.close {
		flex-shrink: 0;
	}
</style>
