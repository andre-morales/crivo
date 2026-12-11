<script lang="ts">
	import { MessageSquare, Plus, Trash } from '@lucide/svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import type { AiConversationSummary } from '#lib/server/ai/conversations';

	interface Props {
		conversations: readonly AiConversationSummary[];
		activeId: number | null;
		disabled?: boolean;
		onNew: () => void | Promise<void>;
		onSelect: (id: number) => void | Promise<void>;
		onDelete: (id: number) => void | Promise<void>;
	}

	const { conversations, activeId, disabled = false, onNew, onSelect, onDelete }: Props = $props();

	let pendingDelete = $state<AiConversationSummary | null>(null);

	/**
	 * Format an ISO timestamp into a compact pt-BR date/time label.
	 */
	function formatThreadDate(iso: string): string {
		const parsed = new Date(iso);
		if (Number.isNaN(parsed.getTime())) {
			return '';
		}
		return parsed.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
	}

	async function confirmDelete(): Promise<void> {
		if (!pendingDelete) return;
		const targetId = pendingDelete.id;
		pendingDelete = null;
		await onDelete(targetId);
	}
</script>

<aside class="sidebar card">
	<div class="head">
		<button type="button" class="btn btn--filled new-btn" {disabled} onclick={onNew}>
			<Plus size={16} />
			Nova conversa
		</button>
	</div>

	<div class="list">
		{#if conversations.length === 0}
			<p class="empty muted">Nenhuma conversa ainda.</p>
		{:else}
			{#each conversations as thread (thread.id)}
				<div class={['item', { active: thread.id === activeId }]}>
					<button
						type="button"
						class="select"
						{disabled}
						onclick={async () => {
							await onSelect(thread.id);
						}}
					>
						<MessageSquare size={15} class="icon" />
						<span class="title">{thread.title}</span>
						<span class="date muted">{formatThreadDate(thread.updatedAt)}</span>
					</button>
					<button
						type="button"
						class="btn btn--icon btn--sm delete"
						title="Excluir conversa"
						{disabled}
						onclick={() => {
							pendingDelete = thread;
						}}
					>
						<Trash size={14} />
					</button>
				</div>
			{/each}
		{/if}
	</div>
</aside>

<ConfirmDialog
	open={pendingDelete !== null}
	title="Excluir conversa"
	confirmLabel="Excluir"
	danger
	onCancel={() => {
		pendingDelete = null;
	}}
	onConfirm={confirmDelete}
>
	Tem certeza que deseja excluir a conversa
	<strong>{pendingDelete?.title ?? ''}</strong>? Todas as mensagens serão removidas.
</ConfirmDialog>

<style lang="scss">
	@use 'tokens' as *;

	.sidebar {
		display: flex;
		flex-direction: column;
		padding: 0;
		overflow: hidden;
		min-height: 0;
	}

	.head {
		padding: 0.75rem;
		border-bottom: 1px solid $border;
	}

	.new-btn {
		width: 100%;
		justify-content: center;
	}

	.list {
		flex: 1;
		overflow-y: auto;
		padding: 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.empty {
		margin: 1rem 0.5rem;
		font-size: 0.85rem;
		text-align: center;
	}

	.item {
		display: flex;
		align-items: baseline;
		border-radius: $card-radius;
		padding-right: 0.2rem;

		&:hover {
			background: $surface-muted;
		}

		&.active {
			background: $accent-soft;

			.select {
				color: $accent-hover;
				font-weight: 600;
			}
		}
	}

	.select {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.5rem 0.15rem 0.5rem 0.5rem;
		border: none;
		background: transparent;
		color: $text;
		font-size: 0.86rem;
		text-align: left;
		cursor: pointer;
	}

	.title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.date {
		font-size: 0.75rem;
		flex-shrink: 0;
	}

	.delete {
		flex-shrink: 0;
		color: $text-muted;

		&:hover {
			color: $negative;
		}
	}
</style>
