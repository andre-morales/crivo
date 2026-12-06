<script lang="ts">
	import type { Snippet } from 'svelte';

	const {
		open,
		title,
		confirmLabel = 'Confirmar',
		cancelLabel = 'Cancelar',
		danger = false,
		onCancel,
		onConfirm,
		children
	}: {
		open: boolean;
		title: string;
		confirmLabel?: string;
		cancelLabel?: string;
		danger?: boolean;
		onCancel: () => void;
		onConfirm: () => void;
		children: Snippet;
	} = $props();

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
	class="confirm-dialog"
	oncancel={(e) => {
		e.preventDefault();
		onCancel();
	}}
	onclick={(e) => {
		if (e.target === dialogEl) {
			onCancel();
		}
	}}
>
	<div class="confirm-dialog__content">
		<h2>{title}</h2>
		<div class="confirm-dialog__body">
			{@render children()}
		</div>
		<div class="confirm-dialog__actions">
			<button class="btn btn--outlined btn--lg" type="button" onclick={onCancel}>
				{cancelLabel}
			</button>
			<button
				class="btn btn--filled btn--lg"
				class:btn--danger={danger}
				type="button"
				onclick={onConfirm}
			>
				{confirmLabel}
			</button>
		</div>
	</div>
</dialog>

<style lang="scss">
	@use 'tokens' as *;

	.confirm-dialog {
		margin: auto;
		padding: 0;
		width: min(440px, calc(100vw - 2rem));
		border: 1px solid $border;
		border-radius: $card-radius;
		background: $surface;
		color: $text;
		box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22);
	}

	.confirm-dialog::backdrop {
		background: rgba(15, 23, 42, 0.45);
	}

	.confirm-dialog__content {
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.confirm-dialog__content h2 {
		margin: 0;
		font-size: 1.08rem;
	}

	.confirm-dialog__body {
		font-size: 0.92rem;
		color: $text-muted;
	}

	.confirm-dialog__actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 0.35rem;
	}
</style>
