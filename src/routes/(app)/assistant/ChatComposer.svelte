<script lang="ts">
	import { FileText, Paperclip, Send, X } from '@lucide/svelte';
	import {
		MAX_DOCUMENT_BYTES,
		resolveDocumentMimeType,
		SUPPORTED_DOCUMENT_ACCEPT
	} from '#lib/ai/attachments';
	import Callout from '#lib/components/ui/Callout.svelte';
	import { formatFileSize } from './format';

	interface Props {
		configured: boolean;
		disabled?: boolean;
		sending?: boolean;
		sendError?: string | null;
		onSend: (payload: { text: string; document: File | null }) => Promise<boolean>;
		onClearSendError?: () => void;
	}

	const {
		configured,
		disabled = false,
		sending = false,
		sendError = null,
		onSend,
		onClearSendError
	}: Props = $props();

	let draft = $state('');
	let selectedDocument = $state<File | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let validationError = $state<string | null>(null);

	const isInputDisabled = $derived(disabled || sending || !configured);
	const activeError = $derived(validationError ?? sendError);

	function clearSelectedDocument(): void {
		selectedDocument = null;
		if (fileInputEl) {
			fileInputEl.value = '';
		}
	}

	function handleFileChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0] ?? null;
		if (!file) return;

		if (!resolveDocumentMimeType(file.name, file.type)) {
			validationError = 'Formato de documento não suportado.';
			clearSelectedDocument();
			return;
		}
		if (file.size > MAX_DOCUMENT_BYTES) {
			validationError = 'O documento excede o limite de 20 MB.';
			clearSelectedDocument();
			return;
		}

		validationError = null;
		onClearSendError?.();
		selectedDocument = file;
	}

	function resetComposer(): void {
		draft = '';
		clearSelectedDocument();
	}

	async function handleSubmit(): Promise<void> {
		const text = draft.trim();
		const document = selectedDocument;
		if ((!text && !document) || isInputDisabled) {
			return;
		}

		validationError = null;
		const succeeded = await onSend({ text, document });
		if (succeeded) {
			resetComposer();
		}
	}

	async function handleKeydown(event: KeyboardEvent): Promise<void> {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			await handleSubmit();
		}
	}
</script>

{#if activeError}
	<div class="error-box">
		<Callout variant="error">{activeError}</Callout>
	</div>
{/if}

{#if selectedDocument}
	<div class="staged-file">
		<span class="staged-chip">
			<FileText size={14} />
			<span class="staged-name">{selectedDocument.name}</span>
			<span class="muted">({formatFileSize(selectedDocument.size)})</span>
			<button
				type="button"
				class="btn btn--icon btn--sm"
				title="Remover documento"
				disabled={isInputDisabled}
				onclick={clearSelectedDocument}
			>
				<X size={14} />
			</button>
		</span>
	</div>
{/if}

<form
	onsubmit={async (event: SubmitEvent) => {
		event.preventDefault();
		await handleSubmit();
	}}
>
	<input
		bind:this={fileInputEl}
		type="file"
		accept={SUPPORTED_DOCUMENT_ACCEPT}
		class="hidden-file"
		disabled={isInputDisabled}
		onchange={handleFileChange}
	/>
	<button
		type="button"
		class="btn btn--outlined btn--icon btn--lg"
		title="Anexar"
		disabled={isInputDisabled}
		onclick={() => {
			fileInputEl?.click();
		}}
	>
		<Paperclip size={17} />
	</button>

	<textarea
		class="input prompt"
		rows={2}
		placeholder={configured
			? 'Digite sua mensagem ou anexe um documento.'
			: 'Configure o modelo de IA em Configurações para conversar.'}
		disabled={isInputDisabled}
		bind:value={draft}
		onkeydown={handleKeydown}></textarea>

	<button
		type="submit"
		class="btn btn--filled btn--lg send-btn"
		disabled={isInputDisabled || (!draft.trim() && !selectedDocument)}
	>
		<Send size={16} />
		{sending ? 'Enviando...' : 'Enviar'}
	</button>
</form>

<style lang="scss">
	@use 'tokens' as *;

	.error-box {
		padding: 0 1rem 0.75rem;
	}

	.staged-file {
		padding: 0.5rem;
		border-top: 1px solid $border;
		background: $surface;
	}

	.staged-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.2rem 0.3rem 0.2rem 0.6rem;
		border-radius: $card-radius;
		border: 1px solid $border;
		background: $surface-muted;
		font-size: 0.82rem;
	}

	.staged-name {
		max-width: 320px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 500;
	}

	.hidden-file {
		display: none;
	}

	form {
		display: flex;
		align-items: flex-end;
		gap: 0.55rem;
		padding: 0.75rem 1rem;
		border-top: 1px solid $border;
		background: $surface;
	}

	.prompt {
		flex: 1;
		height: auto;
		min-height: 52px;
		max-height: 160px;
		padding: 0.55rem 0.75rem;
		resize: vertical;
		line-height: 1.4;
	}

	.send-btn {
		flex-shrink: 0;
	}
</style>
