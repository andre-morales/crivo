<script lang="ts">
	/**
	 * Dedicated `/investments/assets` upload modal, runs the stateless
	 * `/api/ai/extract-fixed-income` extraction endpoint, and hands the ephemeral proposal
	 * directly to `FixedIncomeImportModal`.
	 */
	import { Upload } from '@lucide/svelte';
	import {
		MAX_DOCUMENT_COUNT,
		SUPPORTED_DOCUMENT_ACCEPT,
		validateStagedDocuments
	} from '#lib/ai/attachments';
	import type { FixedIncomeImportProposal } from '#lib/ai/fixed-income-import-schema';
	import FixedIncomeImportModal from '#lib/components/portfolio/FixedIncomeImportModal.svelte';
	import AttachmentChip from '#lib/components/ui/AttachmentChip.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import type { AiProviderStatus } from '#lib/server/ai/driver';

	interface ExtractApiResponse {
		ok: boolean;
		proposal?: FixedIncomeImportProposal;
		error?: string;
	}

	interface Props {
		open: boolean;
		aiStatus: AiProviderStatus;
		onClose: () => void;
		onImported: () => Promise<void> | void;
	}

	const { open, aiStatus, onClose, onImported }: Props = $props();

	let stagedFiles = $state<File[]>([]);
	let isDragging = $state(false);
	let extracting = $state(false);
	let errorMessage = $state<string | null>(null);
	let emptyNotice = $state<string | null>(null);
	let activeProposal = $state<FixedIncomeImportProposal | null>(null);
	let confirmDiscardOpen = $state(false);
	let fileInputEl = $state<HTMLInputElement | null>(null);

	const isAtDocumentLimit = $derived(stagedFiles.length >= MAX_DOCUMENT_COUNT);
	const isDropzoneDisabled = $derived(extracting || isAtDocumentLimit);

	function resetUploadState(): void {
		stagedFiles = [];
		isDragging = false;
		errorMessage = null;
		emptyNotice = null;
		if (fileInputEl) {
			fileInputEl.value = '';
		}
	}

	function setExtracting(next: boolean): void {
		extracting = next;
	}

	function applyExtractError(message: string): void {
		errorMessage = message;
		emptyNotice = null;
	}

	function applyExtractProposal(proposal: FixedIncomeImportProposal): void {
		if (proposal.rows.length === 0) {
			emptyNotice =
				proposal.skippedNonRfCount > 0
					? `Nenhuma posição de Renda Fixa foi encontrada nos documentos (${proposal.skippedNonRfCount} posição(ões) de outras classes ignoradas).`
					: 'Nenhuma posição de Renda Fixa foi encontrada nos documentos enviados.';
			return;
		}
		errorMessage = null;
		emptyNotice = null;
		activeProposal = proposal;
	}

	function addFiles(incoming: readonly File[]): void {
		if (incoming.length === 0 || extracting) return;

		const validationError = validateStagedDocuments(stagedFiles.length, incoming);
		if (validationError) {
			errorMessage = validationError;
			return;
		}

		errorMessage = null;
		emptyNotice = null;
		stagedFiles = [...stagedFiles, ...incoming];
	}

	function handleFileInputChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const incoming = Array.from(input.files ?? []);
		input.value = '';
		addFiles(incoming);
	}

	function removeFile(index: number): void {
		if (extracting) return;
		stagedFiles = stagedFiles.filter((_, i) => i !== index);
		errorMessage = null;
		emptyNotice = null;
	}

	function handleDragOver(event: DragEvent): void {
		event.preventDefault();
		if (!isDropzoneDisabled) {
			isDragging = true;
		}
	}

	function handleDragLeave(event: DragEvent): void {
		const current = event.currentTarget as HTMLElement;
		const related = event.relatedTarget as Node | null;
		if (!related || !current.contains(related)) {
			isDragging = false;
		}
	}

	function handleDrop(event: DragEvent): void {
		event.preventDefault();
		isDragging = false;
		if (isDropzoneDisabled) return;
		addFiles(Array.from(event.dataTransfer?.files ?? []));
	}

	function handleUploadModalClose(): void {
		if (extracting) return;
		resetUploadState();
		onClose();
	}

	function handleReviewRequestClose(): void {
		confirmDiscardOpen = true;
	}

	function handleDiscardCancel(): void {
		confirmDiscardOpen = false;
	}

	function handleDiscardConfirm(): void {
		confirmDiscardOpen = false;
		activeProposal = null;
		resetUploadState();
		onClose();
	}

	async function handleReviewConfirmed(): Promise<void> {
		confirmDiscardOpen = false;
		activeProposal = null;
		resetUploadState();
		onClose();
		await onImported();
	}

	async function handleExtract(): Promise<void> {
		if (stagedFiles.length === 0 || extracting) return;

		setExtracting(true);
		errorMessage = null;
		emptyNotice = null;

		const formData = new FormData();
		for (const file of stagedFiles) {
			formData.append('document', file);
		}

		try {
			const response = await fetch('/api/ai/extract-fixed-income', {
				method: 'POST',
				body: formData
			});
			const payload = (await response.json()) as ExtractApiResponse;

			if (!payload.ok || !payload.proposal) {
				applyExtractError(payload.error ?? 'Não foi possível extrair posições dos documentos.');
				return;
			}

			applyExtractProposal(payload.proposal);
		} catch {
			applyExtractError('Não foi possível se conectar ao servidor.');
		} finally {
			setExtracting(false);
		}
	}
</script>

{#snippet uploadSubtitle()}
	Atualmente suporta a importação de posições de <strong>Renda Fixa</strong> a partir de extratos de corretoras
	ou da B3.
{/snippet}

{#snippet uploadFooter()}
	<div class="footer-actions">
		<button
			type="button"
			class="btn btn--outlined"
			disabled={extracting}
			onclick={handleUploadModalClose}
		>
			Cancelar
		</button>
		<button
			type="button"
			class="btn btn--filled"
			disabled={extracting || stagedFiles.length === 0}
			onclick={handleExtract}
		>
			{extracting ? 'Extraindo...' : 'Extrair posições'}
		</button>
	</div>
{/snippet}

<ModalDialog
	open={open && activeProposal === null}
	title="Importar ativos"
	size="md"
	subtitle={aiStatus.configured ? uploadSubtitle : undefined}
	footer={aiStatus.configured ? uploadFooter : undefined}
	onClose={handleUploadModalClose}
>
	{#if !aiStatus.configured}
		<Callout variant="warning">
			Configure sua chave de API e selecione um modelo Gemini em
			<a href="/settings" class="inline-link">Configurações</a> para importar posições a partir de documentos.
		</Callout>
	{:else}
		<input
			bind:this={fileInputEl}
			type="file"
			multiple
			accept={SUPPORTED_DOCUMENT_ACCEPT}
			hidden
			disabled={isDropzoneDisabled}
			onchange={handleFileInputChange}
		/>

		<button
			type="button"
			class={['dropzone', { dragging: isDragging }]}
			disabled={isDropzoneDisabled}
			onclick={() => {
				fileInputEl?.click();
			}}
			ondragover={handleDragOver}
			ondragleave={handleDragLeave}
			ondrop={handleDrop}
		>
			<span class="dropzone-icon">
				<Upload size={22} />
			</span>
			<span class="dropzone-title">
				{#if isAtDocumentLimit}
					Limite de {MAX_DOCUMENT_COUNT} documentos atingido
				{:else}
					Arraste extratos aqui ou clique para selecionar
				{/if}
			</span>
			<span class="dropzone-hint muted">
				PDF, planilhas, imagens ou texto · até {MAX_DOCUMENT_COUNT} arquivos (20 MB cada)
			</span>
		</button>

		{#if errorMessage}
			<Callout variant="error">{errorMessage}</Callout>
		{/if}

		{#if emptyNotice}
			<Callout variant="info">{emptyNotice}</Callout>
		{/if}

		{#if stagedFiles.length > 0}
			<ul class="file-list">
				{#each stagedFiles as file, i (`${file.name}-${i}`)}
					<li>
						<AttachmentChip
							filename={file.name}
							mimeType={file.type}
							sizeBytes={file.size}
							layout="block"
							disabled={extracting}
							onRemove={() => {
								removeFile(i);
							}}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</ModalDialog>

{#if activeProposal}
	<FixedIncomeImportModal
		open={true}
		proposal={activeProposal}
		onClose={handleReviewRequestClose}
		onLoadError={handleDiscardConfirm}
		onConfirmed={handleReviewConfirmed}
	/>
{/if}

<ConfirmDialog
	open={confirmDiscardOpen}
	title="Descartar importação?"
	cancelLabel="Continuar revisando"
	confirmLabel="Descartar"
	danger
	onCancel={handleDiscardCancel}
	onConfirm={handleDiscardConfirm}
>
	Ao fechar esta janela, as posições extraídas serão descartadas e será necessário enviar os
	documentos novamente.
</ConfirmDialog>

<style lang="scss">
	@use 'tokens' as *;

	.dropzone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		width: 100%;
		padding: 1.5rem 1rem;
		border: 1.5px dashed $border;
		border-radius: $card-radius;
		background: $surface-muted;
		color: $text;
		text-align: center;
		cursor: pointer;
		transition:
			border-color 0.15s ease,
			background-color 0.15s ease;

		&:hover:not(:disabled),
		&.dragging {
			border-color: $accent;
			background: $accent-soft;
		}

		&:disabled {
			opacity: 0.6;
			cursor: not-allowed;
		}
	}

	.dropzone-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border-radius: 999px;
		background: $surface;
		color: $accent;
		border: 1px solid $border;
		margin-bottom: 0.15rem;
	}

	.dropzone-title {
		font-size: 0.9rem;
		font-weight: 600;
	}

	.dropzone-hint {
		font-size: 0.78rem;
	}

	.file-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.footer-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
