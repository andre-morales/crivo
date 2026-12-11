<script lang="ts">
	import type { Snippet } from 'svelte';

	type DetailsVariant = 'subtle' | 'bordered';

	interface Props {
		summary: string | Snippet<[boolean]>;
		variant?: DetailsVariant;
		open?: boolean;
		children: Snippet;
	}

	const { summary, variant = 'subtle', open = false, children }: Props = $props();

	let isOpen = $derived(open);
</script>

<details class={['details', variant]} bind:open={isOpen}>
	<summary>
		{#if typeof summary === 'string'}
			{summary}
		{:else}
			{@render summary(isOpen)}
		{/if}
	</summary>

	<div class="body">
		{@render children()}
	</div>
</details>

<style lang="scss">
	@use 'tokens' as *;

	.details {
		summary {
			cursor: pointer;
			user-select: none;
			transition:
				color 0.12s ease,
				background-color 0.12s ease;

			&::marker {
				color: $text-muted;
			}
		}
	}

	.subtle {
		summary {
			width: fit-content;
			padding: 0.2rem 0.4rem;
			margin-left: -0.4rem;
			border-radius: 4px;
			color: $text-muted;
			font: 600 0.8rem $font-sans;
			text-align: left;

			&:hover {
				background: $surface-muted;
				color: $text;
			}
		}

		.body {
			padding-top: 0.65rem;
		}
	}

	.bordered {
		margin: 0 0 1rem;
		font-size: 0.88rem;
		border: 1px solid $border;
		border-radius: $card-radius;

		summary {
			min-height: $control-h-md;
			line-height: $control-h-md;
			padding: 0 0.65rem;
			white-space: nowrap;

			&:hover {
				color: $accent;
			}
		}

		.body {
			padding: 0.5rem 0.65rem 0.65rem;
		}
	}
</style>
