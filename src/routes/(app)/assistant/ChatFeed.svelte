<script lang="ts">
	import { Bot, FileText } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import type { AiChatMessage } from '#lib/server/ai/conversations';
	import { formatFileSize } from './format';

	interface Props {
		messages: readonly AiChatMessage[];
		isMessagePending?: boolean;
		proposal?: Snippet<[AiChatMessage]>;
	}

	const { messages, isMessagePending = false, proposal }: Props = $props();

	let feedEl = $state<HTMLDivElement | null>(null);

	// Scrolls the message feed to the latest bubble whenever messages or pending state update.
	$effect(() => {
		const count = messages.length;
		const pending = isMessagePending;
		if (feedEl && (count > 0 || pending)) {
			feedEl.scrollTop = feedEl.scrollHeight;
		}
	});
</script>

<div class="feed" bind:this={feedEl}>
	{#if messages.length === 0 && !isMessagePending}
		<div class="empty-state">
			<div class="empty-icon">
				<Bot size={26} />
			</div>
			<h2>Como posso ajudar?</h2>
			<p class="muted">Envie uma mensagem e anexe documentos para importar informações.</p>
		</div>
	{:else}
		{#each messages as msg (msg.id)}
			<div class={['row', msg.role === 'USER' ? 'user' : 'assistant']}>
				<div class={['bubble', { wide: msg.proposal !== null }]}>
					{#if msg.attachments.length > 0}
						<div class="attachments">
							{#each msg.attachments as att (att.filename)}
								<span class="att-chip">
									<FileText size={13} />
									<span>{att.filename}</span>
									<span class="att-size">({formatFileSize(att.sizeBytes)})</span>
								</span>
							{/each}
						</div>
					{/if}

					<div class="text">{msg.content}</div>

					{#if proposal && msg.proposal}
						{@render proposal(msg)}
					{/if}
				</div>
			</div>
		{/each}

		{#if isMessagePending}
			<div class="row assistant">
				<div class="bubble pending muted">Pensando...</div>
			</div>
		{/if}
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.feed {
		flex: 1;
		overflow-y: auto;
		padding: 1.15rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.empty-state {
		margin: auto;
		max-width: 440px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;

		h2 {
			margin: 0;
			font-size: 1.1rem;
		}

		p {
			margin: 0;
			font-size: 0.9rem;
		}
	}

	.empty-icon {
		width: 48px;
		height: 48px;
		border-radius: 999px;
		background: $accent-soft;
		color: $accent;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.row {
		display: flex;

		&.user {
			justify-content: flex-end;

			.bubble {
				background: $accent;
				color: $surface;
				border-color: $accent;
			}

			.att-chip {
				background: rgba(255, 255, 255, 0.16);
				border-color: rgba(255, 255, 255, 0.32);
				color: $surface;
			}
		}

		&.assistant {
			justify-content: flex-start;

			.bubble {
				background: $surface-muted;
				color: $text;
			}
		}
	}

	.bubble {
		max-width: min(760px, 85%);
		padding: 0.65rem 0.9rem;
		border-radius: 10px;
		border: 1px solid $border;
		font-size: 0.93rem;
		line-height: 1.45;

		&.wide {
			width: min(680px, 100%);
			max-width: 100%;
		}
	}

	.attachments {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.45rem;
	}

	.att-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.15rem 0.5rem;
		border-radius: 999px;
		border: 1px solid $border;
		font-size: 0.78rem;
	}

	.att-size {
		opacity: 0.8;
	}

	.text {
		white-space: pre-wrap;
		word-break: break-word;
	}

	.pending {
		font-style: italic;
	}
</style>
