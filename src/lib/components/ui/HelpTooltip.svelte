<script lang="ts">
	import type { Snippet } from 'svelte';

	const {
		placement = 'top',
		children
	}: {
		placement?: 'top' | 'bottom';
		children: Snippet;
	} = $props();
</script>

<span class="tip">
	<button type="button" class="trigger">?</button>
	<span class={['bubble', { bottom: placement === 'bottom' }]}>{@render children()}</span>
</span>

<style lang="scss">
	@use 'tokens' as *;

	.tip {
		position: relative;
		display: inline-flex;
		align-items: center;
		vertical-align: middle;
		margin-left: 0.3rem;

		&:hover .bubble,
		&:focus-within .bubble {
			opacity: 1;
			visibility: visible;
		}
	}

	.trigger {
		width: 1.1rem;
		height: 1.1rem;
		padding: 0;
		border-radius: 999px;
		border: 1px solid $tonal;
		background: $tonal-soft;
		color: $text-muted;
		font-size: 0.72rem;
		font-weight: 700;
		line-height: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: help;

		&:hover,
		&:focus-visible {
			border-color: $accent;
			color: $accent;
			background: $accent-soft;
			outline: none;
		}
	}

	.bubble {
		position: absolute;
		left: 50%;
		bottom: calc(100% + 0.45rem);
		transform: translateX(-50%);
		width: max-content;
		max-width: 280px;
		padding: 0.55rem 0.7rem;
		border-radius: 6px;
		border: 1px solid $border;
		background: $text;
		color: #ffffff;
		font-size: 0.78rem;
		font-weight: 400;
		line-height: 1.4;
		text-transform: none;
		letter-spacing: normal;
		white-space: normal;
		box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
		transition: opacity 0.12s ease;
		z-index: 30;

		/* Opens downward so tooltips inside sticky modal headers or top rows are not clipped by the top edge. */
		&.bottom {
			bottom: auto;
			top: calc(100% + 0.45rem);
		}
	}
</style>
