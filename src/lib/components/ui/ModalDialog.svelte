<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		title: string;
		size?: 'sm' | 'md' | 'lg' | 'xl';
		showCloseButton?: boolean;
		onClose: () => void;
		subtitle?: Snippet;
		headerExtra?: Snippet;
		subheader?: Snippet;
		footer?: Snippet;
		children: Snippet;
	}

	const {
		open,
		title,
		size = 'md',
		showCloseButton = true,
		onClose,
		subtitle,
		headerExtra,
		subheader,
		footer,
		children
	}: Props = $props();

	let dialogEl = $state<HTMLDialogElement | null>(null);

	// Depends on `open` and `dialogEl`: keeps the native `<dialog>` top-layer state synced with the prop.
	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			dialogEl.showModal();
		} else if (!open && dialogEl.open) {
			dialogEl.close();
		}
	});
</script>

<dialog
	bind:this={dialogEl}
	class={['dialog', { sm: size === 'sm', lg: size === 'lg', xl: size === 'xl' }]}
	oncancel={(e) => {
		e.preventDefault();
		onClose();
	}}
	onclick={(e) => {
		if (e.target === dialogEl) {
			onClose();
		}
	}}
>
	<div class="content">
		<header class="header">
			<div class="titles">
				<div class="title-row">
					<h2>{title}</h2>
					{#if headerExtra}
						{@render headerExtra()}
					{/if}
				</div>
				{#if subtitle}
					<div class="subtitle">{@render subtitle()}</div>
				{/if}
			</div>
			{#if showCloseButton}
				<button class="btn btn--icon btn--sm" type="button" title="Fechar" onclick={onClose}>
					<X size={18} />
				</button>
			{/if}
		</header>
		{#if subheader}
			<div class="subheader">
				{@render subheader()}
			</div>
		{/if}
		<div class="body">
			{@render children()}
		</div>
		{#if footer}
			<footer class="footer">
				{@render footer()}
			</footer>
		{/if}
	</div>
</dialog>

<style lang="scss">
	@use 'tokens' as *;

	.dialog {
		max-width: calc(100vw - 1rem);
		width: 30rem;
		padding: 1.25rem;
		border: 1px solid $border;
		border-radius: $card-radius;
		background: $surface;
		color: $text;
		box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22);
	}

	.sm {
		width: min(440px, calc(100vw - 2rem));
	}

	.lg {
		width: 51rem;
	}

	/* Safety check: keep flex layout on .content (never unconditionally on <dialog>) so the
	   user-agent dialog:not([open]) display:none rule stays intact while closed. */
	.xl {
		width: min(1040px, calc(100vw - 2rem));
		max-height: 90vh;
		padding: 0;
		overflow: hidden;

		.content {
			max-height: 90vh;
			gap: 0;
			overflow: hidden;
		}

		.header {
			position: relative;
			z-index: 2;
			flex-shrink: 0;
			padding: 1rem 1.25rem 0.85rem;
			border-bottom: 1px solid $border;
			background: $surface;
		}

		.subheader {
			position: relative;
			z-index: 1;
			flex-shrink: 0;
			padding: 0.65rem 1.25rem;
			border-bottom: 1px solid $border;
			background: $surface;
		}

		.body {
			position: relative;
			z-index: 0;
			flex: 1;
			min-height: 0;
			overflow-y: auto;
			padding: 1rem 1.25rem;
			background: $bg;
		}

		.footer {
			flex-shrink: 0;
			padding: 0.85rem 1.25rem;
			border-top: 1px solid $border;
			background: $surface;
		}
	}

	.dialog::backdrop {
		background: rgba(15, 23, 42, 0.45);
	}

	.content {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.titles {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
		flex: 1;
	}

	.title-row {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.titles h2 {
		margin: 0;
		font-size: 1.08rem;
	}

	.subtitle {
		margin: 0;
		font-size: 0.86rem;
		color: $text-muted;
	}

	.body {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
</style>
