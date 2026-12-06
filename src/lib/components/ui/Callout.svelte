<script lang="ts">
	import type { Snippet } from 'svelte';

	type CalloutVariant = 'error' | 'warning' | 'info' | 'success';

	interface Props {
		variant?: CalloutVariant;
		children: Snippet;
	}

	const { variant = 'info', children }: Props = $props();
</script>

<div
	class="callout"
	class:callout--error={variant === 'error'}
	class:callout--warning={variant === 'warning'}
	class:callout--info={variant === 'info'}
	class:callout--success={variant === 'success'}
>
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

	.callout--success {
		background: #f0fdf4;
		border-color: #bbf7d0;
		color: $positive;
	}

	.callout--error {
		background: $negative-soft;
		border-color: #fecaca;
		color: $negative;
	}

	.callout--warning {
		background: #fffbeb;
		border-color: #fde68a;
		color: $warning;
	}

	.callout--info {
		background: $tonal-soft;
		border-color: $tonal;
		color: $text-muted;
	}
</style>
