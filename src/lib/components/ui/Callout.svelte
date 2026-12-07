<script lang="ts">
	import type { Snippet } from 'svelte';

	type CalloutVariant = 'error' | 'warning' | 'info';

	interface Props {
		variant?: CalloutVariant;
		children: Snippet;
	}

	const { variant = 'info', children }: Props = $props();
</script>

<div class={['callout', variant]}>
	{@render children()}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.callout {
		margin: 0 0 1rem;
		padding: 0.65rem 0.9rem;
		border-radius: $card-radius;
		font-size: 0.88rem;
		border: 1px solid transparent;
	}

	.error {
		background: $negative-soft;
		border-color: #fecaca;
		color: $negative;
	}

	.warning {
		background: #fffbeb;
		border-color: #fde68a;
		color: $warning;
	}

	.info {
		background: $tonal-soft;
		border-color: $tonal;
		color: $text-muted;
	}
</style>
