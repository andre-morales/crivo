<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		active?: boolean;
		align?: 'left' | 'right';
		size?: 'lg' | 'md' | 'sm';
		trigger: Snippet;
		children: Snippet;
	}

	const { active = false, align = 'right', size = 'md', trigger, children }: Props = $props();

	let open = $state(false);
	let rootEl = $state<HTMLDivElement | null>(null);

	/**
	 * Close the popover menu when clicking outside its container.
	 */
	function handleWindowClick(event: MouseEvent): void {
		if (open && rootEl && event.target instanceof Node && !rootEl.contains(event.target)) {
			open = false;
		}
	}

	/**
	 * Close the popover menu on Escape.
	 */
	function handleWindowKeydown(event: KeyboardEvent): void {
		if (open && event.key === 'Escape') {
			open = false;
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<div class="popover" bind:this={rootEl}>
	<button
		type="button"
		class="btn btn--outlined popover__trigger"
		class:btn--lg={size === 'lg'}
		class:btn--sm={size === 'sm'}
		class:popover__trigger--active={open || active}
		onclick={() => (open = !open)}
	>
		{@render trigger()}
		<span class="popover__caret">▾</span>
	</button>

	{#if open}
		<div class="popover__menu" class:popover__menu--left={align === 'left'}>
			{@render children()}
		</div>
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.popover {
		position: relative;
		display: inline-block;
	}

	.popover__trigger--active {
		border-color: $tonal;
		color: $text;
		background: $tonal-soft;
	}

	.popover__caret {
		font-size: 0.72rem;
		line-height: 1;
	}

	.popover__menu {
		position: absolute;
		right: 0;
		top: calc(100% + 0.35rem);
		z-index: 25;
		min-width: 215px;
		padding: 0.45rem;
		border-radius: $card-radius;
		border: 1px solid $border;
		background: $surface;
		box-shadow: 0 10px 25px rgba(15, 23, 42, 0.12);
	}

	.popover__menu--left {
		left: 0;
		right: auto;
	}
</style>
