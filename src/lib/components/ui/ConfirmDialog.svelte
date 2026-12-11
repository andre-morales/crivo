<script lang="ts">
	import type { Snippet } from 'svelte';
	import ModalDialog from './ModalDialog.svelte';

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
</script>

<ModalDialog {open} {title} size="sm" showCloseButton={false} onClose={onCancel}>
	<div class="message">
		{@render children()}
	</div>

	{#snippet footer()}
		<div class="actions">
			<button class="btn btn--outlined btn--lg" type="button" onclick={onCancel}>
				{cancelLabel}
			</button>
			<button
				class={['btn btn--filled btn--lg', { 'btn--danger': danger }]}
				type="button"
				onclick={onConfirm}
			>
				{confirmLabel}
			</button>
		</div>
	{/snippet}
</ModalDialog>

<style lang="scss">
	@use 'tokens' as *;

	.message {
		font-size: 0.92rem;
		color: $text-muted;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 0.35rem;
	}
</style>
