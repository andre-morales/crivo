<script lang="ts">
	import { X } from '@lucide/svelte';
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
	class={['dialog', { lg: size === 'lg' }]}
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
				<h2>{title}</h2>
				{#if subtitle}
					<p class="subtitle">{@render subtitle()}</p>
				{/if}
			</div>
			<button class="btn btn--icon btn--sm" type="button" title="Fechar" onclick={onClose}>
				<X size={18} />
			</button>
		</header>
		<div class="body">
			{@render children()}
		</div>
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

	.lg {
		width: 51rem;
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
		gap: 0.2rem;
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
