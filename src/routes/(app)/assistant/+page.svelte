<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import Callout from '#lib/components/ui/Callout.svelte';
	import { getToastContext } from '#lib/components/ui/toast.svelte';
	import type { AiChatMessage, AiConversationSummary } from '#lib/server/ai/conversations';
	import type { PageData } from './$types';
	import ChatComposer from './ChatComposer.svelte';
	import ChatFeed from './ChatFeed.svelte';
	import ChatMessageProposal from './ChatMessageProposal.svelte';
	import ChatSidebar from './ChatSidebar.svelte';

	interface ChatApiResponse {
		ok: boolean;
		error?: string;
		conversation?: AiConversationSummary;
		userMessage?: AiChatMessage;
		assistantMessage?: AiChatMessage;
	}

	const { data }: { data: PageData } = $props();
	const toastController = getToastContext();

	let conversations = $derived<AiConversationSummary[]>(data.conversations);
	let activeConversation = $derived<AiConversationSummary | null>(data.activeConversation);
	let messages = $derived<AiChatMessage[]>(data.messages);

	let sending = $state(false);
	let submittingProposalCount = $state(0);
	let sendError = $state<string | null>(null);
	let composerResetNonce = $state(0);

	const isBusy = $derived(sending || submittingProposalCount > 0);
	const composerKey = $derived(`${activeConversation?.id ?? 'new'}:${composerResetNonce}`);

	afterNavigate(() => {
		sendError = null;
	});

	function handleMessageUpdated(updated: AiChatMessage): void {
		messages = messages.map((msg) => (msg.id === updated.id ? updated : msg));
	}

	function handleProposalSubmittingChange(submitting: boolean): void {
		submittingProposalCount = Math.max(0, submittingProposalCount + (submitting ? 1 : -1));
	}

	async function handleNewConversation(): Promise<void> {
		sendError = null;
		activeConversation = null;
		messages = [];
		composerResetNonce += 1;
		await goto('/assistant?new=1');
	}

	async function handleSelectConversation(id: number): Promise<void> {
		if (activeConversation?.id === id) return;
		sendError = null;
		await goto(`/assistant?c=${id}`);
	}

	async function handleDeleteConversation(id: number): Promise<void> {
		try {
			const response = await fetch(`/api/ai/conversations/${id}`, { method: 'DELETE' });
			const payload = (await response.json()) as { ok: boolean; error?: string };
			if (!payload.ok) {
				toastController.show({
					variant: 'error',
					message: payload.error ?? 'Não foi possível excluir a conversa.'
				});
				return;
			}

			const remaining = conversations.filter((item) => item.id !== id);
			conversations = remaining;
			if (activeConversation?.id === id) {
				if (remaining.length > 0) {
					await goto(`/assistant?c=${remaining[0].id}`, { replace: true });
				} else {
					activeConversation = null;
					messages = [];
					await goto('/assistant?new=1', { replace: true });
				}
			}
			toastController.show({ variant: 'success', message: 'Conversa excluída.' });
		} catch {
			toastController.show({ variant: 'error', message: 'Erro de conexão ao excluir conversa.' });
		}
	}

	function applySentExchange(
		savedConversation: AiConversationSummary,
		userMessage: AiChatMessage,
		assistantMessage: AiChatMessage
	): void {
		activeConversation = savedConversation;
		messages = [...messages, userMessage, assistantMessage];
		conversations = [
			savedConversation,
			...conversations.filter((item) => item.id !== savedConversation.id)
		];
	}

	async function handleSend({
		text,
		document
	}: {
		text: string;
		document: File | null;
	}): Promise<boolean> {
		if ((!text && !document) || isBusy || !data.aiStatus.configured) {
			return false;
		}

		sending = true;
		sendError = null;
		const previousConversationId = activeConversation?.id ?? null;

		try {
			let response: Response;
			if (document) {
				const formData = new FormData();
				formData.set('message', text);
				if (previousConversationId !== null) {
					formData.set('conversationId', String(previousConversationId));
				}
				formData.set('document', document);
				response = await fetch('/api/ai/chat', {
					method: 'POST',
					body: formData
				});
			} else {
				response = await fetch('/api/ai/chat', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						conversationId: previousConversationId,
						message: text
					})
				});
			}

			const payload = (await response.json()) as ChatApiResponse;

			if (
				!payload.ok ||
				!payload.conversation ||
				!payload.userMessage ||
				!payload.assistantMessage
			) {
				sendError = payload.error ?? 'Não foi possível enviar a mensagem.';
				return false;
			}

			applySentExchange(payload.conversation, payload.userMessage, payload.assistantMessage);

			if (previousConversationId !== payload.conversation.id) {
				await goto(`/assistant?c=${payload.conversation.id}`, {
					replace: true
				});
			}

			return true;
		} catch {
			sendError = 'Não foi possível se conectar ao servidor.';
			return false;
		} finally {
			sending = false;
		}
	}
</script>

<section class="page-head">
	<div>
		<h1>Assistente</h1>
		<p class="muted">
			Converse com o modelo de IA ou envie extratos e relatórios para importar ativos, marcações, e
			outros.
			{#if data.aiStatus.model}
				<span class="badge model-badge">{data.aiStatus.model}</span>
			{/if}
		</p>
	</div>
</section>

{#if !data.aiStatus.configured}
	<div class="notice">
		<Callout variant="warning">
			Configure sua chave de API e selecione um modelo em
			<a href="/settings" class="inline-link">Configurações</a> para ativar o assistente.
		</Callout>
	</div>
{/if}

<div class="workspace">
	<ChatSidebar
		{conversations}
		activeId={activeConversation?.id ?? null}
		disabled={isBusy}
		onNew={handleNewConversation}
		onSelect={handleSelectConversation}
		onDelete={handleDeleteConversation}
	/>

	<section class="chat card">
		<ChatFeed {messages} isMessagePending={sending}>
			{#snippet proposal(msg: AiChatMessage)}
				<ChatMessageProposal
					message={msg}
					onMessageUpdated={handleMessageUpdated}
					onSubmittingChange={handleProposalSubmittingChange}
				/>
			{/snippet}
		</ChatFeed>

		{#key composerKey}
			<ChatComposer
				configured={data.aiStatus.configured}
				disabled={isBusy}
				{sending}
				{sendError}
				onSend={handleSend}
				onClearSendError={() => {
					sendError = null;
				}}
			/>
		{/key}
	</section>
</div>

<style lang="scss">
	@use 'tokens' as *;

	.page-head {
		h1 {
			margin: 0 0 0.25rem;
			font-size: 1.45rem;
		}

		p {
			margin: 0;
			display: flex;
			align-items: center;
			gap: 0.5rem;
			flex-wrap: wrap;
		}
	}

	.model-badge {
		font-family: $font-mono;
	}

	.notice {
		margin-bottom: 1rem;
	}

	.workspace {
		display: grid;
		grid-template-columns: 260px minmax(0, 1fr);
		gap: 1rem;
		height: calc(100vh - 185px);
		min-height: 460px;
	}

	.chat {
		display: flex;
		flex-direction: column;
		padding: 0;
		min-height: 0;
		overflow: hidden;
	}

	@media (max-width: 820px) {
		.workspace {
			grid-template-columns: 1fr;
			grid-template-rows: 200px minmax(0, 1fr);
			height: calc(100vh - 170px);
		}
	}
</style>
