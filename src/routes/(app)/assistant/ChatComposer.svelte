<script lang="ts">
	import { Paperclip, Send } from '@lucide/svelte';
	import {
		MAX_DOCUMENT_COUNT,
		SUPPORTED_DOCUMENT_ACCEPT,
		validateStagedDocuments
	} from '#lib/ai/attachments';
	import AttachmentChip from '#lib/components/ui/AttachmentChip.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';

	interface Props {
		configured: boolean;
		disabled?: boolean;
		sending?: boolean;
		sendError?: string | null;
		onSend: (payload: { text: string; documents: File[] }) => Promise<boolean>;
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
	let selectedDocuments = $state<File[]>([]);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let validationError = $state<string | null>(null);

	const isInputDisabled = $derived(disabled || sending || !configured);
	const isAtDocumentLimit = $derived(selectedDocuments.length >= MAX_DOCUMENT_COUNT);
	const activeError = $derived(validationError ?? sendError);

	function clearSelectedDocuments(): void {
		selectedDocuments = [];
		if (fileInputEl) {
			fileInputEl.value = '';
		}
	}

	function removeSelectedDocument(index: number): void {
		selectedDocuments = selectedDocuments.filter((_, i) => i !== index);
		validationError = null;
	}

	function handleFileChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const incoming = Array.from(input.files ?? []);
		input.value = '';
		if (incoming.length === 0) return;

		const error = validateStagedDocuments(selectedDocuments.length, incoming);
		if (error) {
			validationError = error;
			return;
		}

		validationError = null;
		onClearSendError?.();
		selectedDocuments = [...selectedDocuments, ...incoming];
	}

	function resetComposer(): void {
		draft = '';
		clearSelectedDocuments();
	}

	async function handleSubmit(): Promise<void> {
		const text = draft.trim();
		const documents = [...selectedDocuments];
		if ((!text && documents.length === 0) || isInputDisabled) {
			return;
		}

		validationError = null;
		const succeeded = await onSend({ text, documents });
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

{#if selectedDocuments.length > 0}
	<div class="staged-files">
		{#each selectedDocuments as file, i (`${file.name}-${i}`)}
			<AttachmentChip
				filename={file.name}
				mimeType={file.type}
				sizeBytes={file.size}
				disabled={isInputDisabled}
				onRemove={() => {
					removeSelectedDocument(i);
				}}
			/>
		{/each}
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
		multiple
		accept={SUPPORTED_DOCUMENT_ACCEPT}
		class="hidden-file"
		disabled={isInputDisabled || isAtDocumentLimit}
		onchange={handleFileChange}
	/>
	<button
		type="button"
		class="btn btn--outlined btn--icon btn--lg"
		title={isAtDocumentLimit
			? `Limite de ${MAX_DOCUMENT_COUNT} documentos atingido`
			: `Anexar documentos (até ${MAX_DOCUMENT_COUNT})`}
		disabled={isInputDisabled || isAtDocumentLimit}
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
			? 'Digite sua mensagem ou anexe até 5 documentos.'
			: 'Configure o modelo de IA em Configurações para conversar.'}
		disabled={isInputDisabled}
		bind:value={draft}
		onkeydown={handleKeydown}></textarea>

	<button
		type="submit"
		class="btn btn--filled btn--lg send-btn"
		disabled={isInputDisabled || (!draft.trim() && selectedDocuments.length === 0)}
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

	.staged-files {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.5rem;
		border-top: 1px solid $border;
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
