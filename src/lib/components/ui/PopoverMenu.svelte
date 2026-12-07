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
		class={[
			'btn btn--outlined',
			{ 'btn--lg': size === 'lg', 'btn--sm': size === 'sm', active: open || active }
		]}
		onclick={() => (open = !open)}
	>
		{@render trigger()}
		<span class="caret">▾</span>
	</button>

	{#if open}
		<div class={['menu', { left: align === 'left' }]}>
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

	.active {
		border-color: $tonal;
		color: $text;
		background: $tonal-soft;
	}

	.caret {
		font-size: 0.72rem;
		line-height: 1;
	}

	.menu {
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

		&.left {
			left: 0;
			right: auto;
		}
	}
</style>
