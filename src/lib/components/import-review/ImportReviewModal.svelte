<script lang="ts" generics="TTab extends string">
	import type { Snippet } from 'svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { ImportReviewSession } from './session.svelte';
	import type { ImportTriageTabOption } from './types';

	interface Props {
		open: boolean;
		title: string;
		session: ImportReviewSession<TTab>;
		tabs: ReadonlyArray<ImportTriageTabOption<TTab>>;
		isDirty: boolean;
		submitting?: boolean;
		confirmLabel?: string;
		confirmDisabled?: boolean;
		emptyMessage?: string;
		errorMessage?: string | null;
		onConfirm: () => void;
		onCancelConfirmed: () => void;
		headerBadge?: Snippet;
		headerControls?: Snippet;
		footerSummary?: Snippet;
		children: Snippet;
	}

	const {
		open,
		title,
		session,
		tabs,
		isDirty,
		submitting = false,
		confirmLabel = 'Confirmar',
		confirmDisabled = false,
		emptyMessage = 'Nenhuma posição nesta visualização.',
		errorMessage = null,
		onConfirm,
		onCancelConfirmed,
		headerBadge,
		headerControls,
		footerSummary,
		children
	}: Props = $props();

	let selectAllEl = $state<HTMLInputElement | null>(null);
	let discardConfirmOpen = $state(false);

	// Depends on `selectAllEl` and `session.someVisibleSelected`: keeps the native indeterminate
	// indicator synced with partial selection on the currently visible triage tab.
	$effect(() => {
		if (selectAllEl) {
			selectAllEl.indeterminate = session.someVisibleSelected;
		}
	});

	// Depends on `open`: ensures the dirty-cancel dialog closes whenever the modal closes externally.
	$effect(() => {
		if (!open && discardConfirmOpen) {
			discardConfirmOpen = false;
		}
	});

	function handleRequestClose(): void {
		if (submitting) return;
		if (!isDirty) {
			onCancelConfirmed();
			return;
		}
		discardConfirmOpen = true;
	}

	function handleDiscardConfirmed(): void {
		discardConfirmOpen = false;
		onCancelConfirmed();
	}

	function handleDiscardCancelled(): void {
		discardConfirmOpen = false;
	}
</script>

<ModalDialog
	{open}
	{title}
	size="xl"
	onClose={handleRequestClose}
	headerExtra={headerBadge}
	subtitle={headerControls}
>
	{#snippet subheader()}
		<div class="triage-bar">
			<label class="select-all">
				<input
					bind:this={selectAllEl}
					type="checkbox"
					checked={session.allVisibleSelected}
					disabled={submitting || !session.hasVisibleRows}
					onchange={session.toggleSelectVisible}
				/>
				<span>Selecionar todos</span>
			</label>

			<div class="tabs-wrap">
				<SegmentedControl
					size="sm"
					options={tabs}
					value={session.activeTab}
					onChange={(next: TTab) => {
						session.setTab(next);
					}}
				/>
			</div>

			<button
				type="button"
				class="btn btn--text btn--sm expand-all"
				disabled={!session.hasVisibleRows}
				onclick={session.toggleExpandVisible}
			>
				{session.allVisibleExpanded ? 'Recolher todos' : 'Expandir todos'}
			</button>
		</div>
	{/snippet}

	{#if errorMessage}
		<div class="error-banner">
			<Callout variant="error">{errorMessage}</Callout>
		</div>
	{/if}

	{#if session.hasVisibleRows}
		<div class="rows-list">
			{@render children()}
		</div>
	{:else}
		<p class="empty muted">{emptyMessage}</p>
	{/if}

	{#snippet footer()}
		<div class="footer-row">
			<div class="footer-summary muted">
				{#if footerSummary}
					{@render footerSummary()}
				{/if}
			</div>

			<div class="footer-actions">
				<button
					type="button"
					class="btn btn--outlined btn--md"
					disabled={submitting}
					onclick={handleRequestClose}
				>
					Cancelar
				</button>
				<button
					type="button"
					class="btn btn--filled btn--md"
					disabled={submitting || confirmDisabled}
					onclick={onConfirm}
				>
					{submitting ? 'Importando...' : confirmLabel}
				</button>
			</div>
		</div>
	{/snippet}
</ModalDialog>

<!-- Safety check: mounted as a sibling of ModalDialog so both native <dialog> elements layer
     cleanly in the browser Top Layer without focus-trap or event-bubbling interference. -->
<ConfirmDialog
	open={discardConfirmOpen}
	title="Descartar alterações?"
	confirmLabel="Descartar"
	cancelLabel="Continuar revisando"
	danger
	onCancel={handleDiscardCancelled}
	onConfirm={handleDiscardConfirmed}
>
	Você tem alterações propostas/selecionadas nesta revisão. Se fechar agora, essas escolhas serão
	descartadas e a proposta voltará ao estado inicial.
</ConfirmDialog>

<style lang="scss">
	@use 'tokens' as *;

	.triage-bar {
		display: flex;
		align-items: center;
		gap: 0.75rem 1rem;
		flex-wrap: wrap;
	}

	.select-all {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.84rem;
		font-weight: 500;
		color: $text;
		cursor: pointer;
		user-select: none;

		input[type='checkbox'] {
			margin: 0;
			accent-color: $accent;
			cursor: pointer;
		}
	}

	.tabs-wrap {
		display: flex;
		align-items: center;
		max-width: 100%;
		overflow-x: auto;
	}

	.expand-all {
		margin-left: auto;
		color: $text-muted;

		&:hover:not(:disabled) {
			color: $accent;
		}
	}

	.error-banner {
		margin-bottom: 0.25rem;
	}

	.rows-list {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.empty {
		margin: 2rem 0;
		text-align: center;
		font-size: 0.88rem;
	}

	.footer-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.footer-summary {
		font-size: 0.86rem;
	}

	.footer-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-left: auto;
	}
</style>
