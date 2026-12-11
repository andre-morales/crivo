<script lang="ts">
	import type { Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { computeTooltipPosition, isTriggerOutsideViewport } from './tooltip-position';

	const {
		children
	}: {
		children: Snippet;
	} = $props();

	let triggerEl = $state<HTMLButtonElement | null>(null);
	let bubbleEl = $state<HTMLSpanElement | null>(null);
	let hovered = $state(false);
	let focused = $state(false);
	let dismissed = $state(false);

	const open = $derived(!dismissed && (hovered || focused));

	function hideBubble(el: HTMLSpanElement): void {
		if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
			el.hidePopover();
		}
	}

	function positionBubble(): void {
		if (!triggerEl || !bubbleEl) {
			return;
		}
		const viewport = {
			width: document.documentElement.clientWidth || window.innerWidth,
			height: document.documentElement.clientHeight || window.innerHeight
		};
		const triggerRect = triggerEl.getBoundingClientRect();
		if (isTriggerOutsideViewport(triggerRect, viewport)) {
			dismissed = true;
			return;
		}

		// Reset to top-left before measuring so max-content wrapping is bounded only by max-width.
		bubbleEl.style.left = '0px';
		bubbleEl.style.top = '0px';

		const bubbleRect = bubbleEl.getBoundingClientRect();
		const pos = computeTooltipPosition(triggerRect, bubbleRect, viewport);
		bubbleEl.style.left = `${pos.x}px`;
		bubbleEl.style.top = `${pos.y}px`;
		bubbleEl.dataset.placement = pos.placement;
	}

	// Depends on `open`, `triggerEl`, and `bubbleEl`: promotes the bubble into the Top Layer
	// via `popover="manual"` while active and keeps its viewport placement synced on scroll/resize.
	$effect(() => {
		const el = bubbleEl;
		if (!el || !triggerEl || !open) {
			if (el) {
				hideBubble(el);
			}
			return;
		}

		if (typeof el.showPopover === 'function' && el.isConnected) {
			if (el.matches(':popover-open') && typeof el.hidePopover === 'function') {
				el.hidePopover();
			}
			el.showPopover();
		}

		positionBubble();

		const handleReposition = () => {
			positionBubble();
		};
		const handleKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
			}
		};

		const offScroll = on(window, 'scroll', handleReposition, { capture: true, passive: true });
		const offResize = on(window, 'resize', handleReposition, { passive: true });
		const offKeydown = on(window, 'keydown', handleKeydown, { capture: true });

		return () => {
			offScroll();
			offResize();
			offKeydown();
			hideBubble(el);
		};
	});
</script>

<span class="tip">
	<button
		bind:this={triggerEl}
		type="button"
		class="trigger"
		onmouseenter={() => {
			dismissed = false;
			hovered = true;
		}}
		onmouseleave={() => {
			hovered = false;
			if (!focused) {
				dismissed = false;
			}
		}}
		onfocus={() => {
			dismissed = false;
			focused = true;
		}}
		onblur={() => {
			focused = false;
			if (!hovered) {
				dismissed = false;
			}
		}}
	>
		?
	</button>
	<span bind:this={bubbleEl} popover="manual" class="bubble">
		{@render children()}
	</span>
</span>

<style lang="scss">
	@use 'tokens' as *;

	.tip {
		display: inline-flex;
		align-items: center;
		vertical-align: middle;
		margin-left: 0.3rem;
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

	/* Safety check: keep `display` unset on `.bubble` so the UA `[popover]:not(:popover-open)`
	   `display: none` rule remains intact while closed. */
	.bubble {
		position: fixed;
		inset: auto;
		margin: 0;
		width: max-content;
		max-width: min(280px, calc(100vw - 16px));
		padding: 0.55rem 0.7rem;
		border-radius: 6px;
		border: 1px solid $border;
		background: $text;
		color: #ffffff;
		overflow: visible;
		font-size: 0.78rem;
		font-weight: 400;
		line-height: 1.4;
		text-align: left;
		text-transform: none;
		letter-spacing: normal;
		white-space: normal;
		box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.12s ease;

		&:popover-open {
			opacity: 1;

			@starting-style {
				opacity: 0;
			}
		}
	}
</style>
