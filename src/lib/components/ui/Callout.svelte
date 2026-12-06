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

<style>
	.callout {
		margin: 0 0 1rem;
		padding: 0.65rem 0.9rem;
		border-radius: var(--radius);
		font-size: 0.88rem;
		border: 1px solid transparent;
	}

	.callout--success {
		background: #f0fdf4;
		border-color: #bbf7d0;
		color: var(--positive);
	}

	.callout--error {
		background: var(--negative-soft);
		border-color: #fecaca;
		color: var(--negative);
	}

	.callout--warning {
		background: #fffbeb;
		border-color: #fde68a;
		color: var(--warning);
	}

	.callout--info {
		background: var(--tonal-soft);
		border-color: var(--tonal);
		color: var(--text-muted);
	}
</style>
