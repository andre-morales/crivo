<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { ToastController } from './toast.svelte';

	const {
		controller
	}: {
		controller: ToastController;
	} = $props();

	let hostEl = $state<HTMLDivElement | null>(null);
	const activeToast = $derived(controller.current);

	function handleFocusOut(event: FocusEvent): void {
		const container = event.currentTarget;
		const nextTarget = event.relatedTarget;
		if (
			container instanceof HTMLElement &&
			nextTarget instanceof Node &&
			container.contains(nextTarget)
		) {
			return;
		}
		controller.resume();
	}

	// Depends on `activeToast`: promotes the popover to the top of the Top Layer (above any open
	// `<dialog>`) whenever a toast is shown, and closes it when cleared.
	$effect(() => {
		if (!hostEl) {
			return;
		}
		if (activeToast) {
			if (typeof hostEl.showPopover === 'function') {
				if (hostEl.matches(':popover-open') && typeof hostEl.hidePopover === 'function') {
					hostEl.hidePopover();
				}
				hostEl.showPopover();
			}
		} else if (typeof hostEl.hidePopover === 'function' && hostEl.matches(':popover-open')) {
			hostEl.hidePopover();
		}
	});
</script>

<div bind:this={hostEl} popover="manual" class="host">
	{#if activeToast}
		<div
			class={['toast', activeToast.variant]}
			role="none"
			onmouseenter={controller.pause}
			onmouseleave={controller.resume}
			onfocusin={controller.pause}
			onfocusout={handleFocusOut}
		>
			<p class="message">{activeToast.message}</p>
			<button
				type="button"
				class="btn btn--icon btn--sm"
				title="Fechar"
				onclick={() => {
					controller.dismiss(activeToast.id);
				}}
			>
				<X size={16} />
			</button>
		</div>
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.host {
		position: fixed;
		inset: auto auto 1.25rem 1.25rem;
		margin: 0;
		padding: 0;
		border: none;
		background: transparent;
		overflow: visible;
		pointer-events: none;
	}

	.toast {
		pointer-events: auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		min-width: 240px;
		max-width: min(420px, calc(100vw - 2.5rem));
		padding: 0.7rem 0.7rem 0.7rem 0.9rem;
		background: $surface;
		color: $text;
		border: 1px solid $border;
		border-right-width: 3px;
		border-radius: $card-radius;
		box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
		font-size: 0.88rem;
		line-height: 1.35;
	}

	.success {
		border-right-color: $positive;
	}

	.error {
		border-right-color: $negative;
	}

	.warning {
		border-right-color: $warning;
	}

	.info {
		border-right-color: $info;
	}

	.message {
		margin: 0;
		word-break: break-word;
	}

	@media (max-width: 768px) {
		.host {
			left: 1rem;
			right: 1rem;
			bottom: 1rem;
			width: auto;
		}

		.toast {
			min-width: 0;
			max-width: none;
			width: 100%;
		}
	}
</style>
