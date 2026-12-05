<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		title: string;
		size?: 'md' | 'lg';
		onClose: () => void;
		subtitle?: Snippet;
		children: Snippet;
	}

	const { open, title, size = 'md', onClose, subtitle, children }: Props = $props();

	let dialogEl = $state<HTMLDialogElement | null>(null);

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
	class="modal-dialog"
	class:modal-dialog--lg={size === 'lg'}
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
	<div class="modal-dialog__content">
		<header class="modal-dialog__header">
			<div class="modal-dialog__titles">
				<h2>{title}</h2>
				{#if subtitle}
					<p class="modal-dialog__subtitle">{@render subtitle()}</p>
				{/if}
			</div>
			<button class="modal-dialog__close" type="button" title="Fechar" onclick={onClose}>×</button>
		</header>
		<div class="modal-dialog__body">
			{@render children()}
		</div>
	</div>
</dialog>

<style>
	.modal-dialog {
		margin: auto;
		padding: 0;
		width: min(480px, calc(100vw - 2rem));
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22);
	}

	.modal-dialog--lg {
		width: min(740px, calc(100vw - 2rem));
	}

	.modal-dialog::backdrop {
		background: rgba(15, 23, 42, 0.45);
	}

	.modal-dialog__content {
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.modal-dialog__header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.modal-dialog__titles {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.modal-dialog__titles h2 {
		margin: 0;
		font-size: 1.08rem;
	}

	.modal-dialog__subtitle {
		margin: 0;
		font-size: 0.86rem;
		color: var(--text-muted);
	}

	.modal-dialog__close {
		border: none;
		background: transparent;
		color: var(--text-muted);
		font-size: 1.35rem;
		line-height: 1;
		padding: 0.1rem 0.35rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}

	.modal-dialog__close:hover {
		background: var(--surface-alt);
		color: var(--text);
	}

	.modal-dialog__body {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
</style>
