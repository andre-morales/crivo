<script lang="ts">
	import { Redo2, Undo2 } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import type { ImportFieldState } from './types';

	interface Props {
		label: string;
		state: ImportFieldState;
		hasDiff?: boolean;
		dbDisplay?: string;
		dbMetaNote?: string | null;
		aiDisplay?: string;
		span2?: boolean;
		tooltipPlacement?: 'top' | 'bottom';
		disabled?: boolean;
		onSelectKeep?: () => void;
		onSelectAi?: () => void;
		tooltip?: Snippet;
		children: Snippet;
	}

	const {
		label,
		state,
		hasDiff = false,
		dbDisplay = '—',
		dbMetaNote = null,
		aiDisplay = '—',
		span2 = false,
		tooltipPlacement = 'top',
		disabled = false,
		onSelectKeep,
		onSelectAi,
		tooltip,
		children
	}: Props = $props();

	const ACTION_VERBS = {
		revert: 'Reverter',
		apply: 'Atualizar'
	} as const;

	const originalLabel = $derived(dbMetaNote ? `${dbDisplay} · ${dbMetaNote}` : dbDisplay);
	const showRevert = $derived(
		onSelectKeep !== undefined && (state === 'custom' || (hasDiff && state === 'ai'))
	);
	const showApply = $derived(
		hasDiff && onSelectAi !== undefined && (state === 'keep' || state === 'custom')
	);
</script>

{#snippet actionLink(kind: 'revert' | 'apply', value: string, onclick: () => void)}
	<button
		type="button"
		class={['hint-link', kind]}
		title="{ACTION_VERBS[kind]} para: {value}"
		{disabled}
		{onclick}
	>
		{#if kind === 'revert'}
			<Undo2 size={12} />
		{:else}
			<Redo2 size={12} />
		{/if}
		<span class='hint-text'>
			{ACTION_VERBS[kind]} ({value})
		</span>
	</button>
{/snippet}

<div class={['diff-field', { 'span-2': span2 }]}>
	<div class="field-head">
		<span class="label">{label}</span>
		{#if state === 'keep' && dbMetaNote}
			<span class="label-meta">· {dbMetaNote}</span>
		{/if}
		{#if tooltip}
			<HelpTooltip placement={tooltipPlacement}>
				{@render tooltip()}
			</HelpTooltip>
		{/if}
		{#if state === 'custom'}
			<span class="edited-tag">Editado</span>
		{/if}
	</div>

	<div class={['control', state]}>
		{@render children()}
	</div>

	{#if showRevert || showApply}
		<div class='diff-hint'>
			{#if showRevert && onSelectKeep}
				{@render actionLink('revert', originalLabel, onSelectKeep)}
			{/if}
			{#if showApply && onSelectAi}
				{@render actionLink('apply', aiDisplay, onSelectAi)}
			{/if}
		</div>
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.diff-field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.field-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.label {
		font-size: 0.78rem;
		color: $text-muted;
	}

	.label-meta {
		font-size: 0.72rem;
		color: $text-muted;
		opacity: 0.85;
	}

	.edited-tag {
		font-size: 0.68rem;
		padding: 0.05rem 0.35rem;
		border-radius: 999px;
		background: #fffbeb;
		color: $warning;
	}

	.control {
		display: flex;
		width: 100%;

		:global(.input) {
			width: 100%;
		}

		&.ai :global(.input),
		&.custom :global(.input) {
			background: #fffbeb;
			border-color: #d9a05b;
		}

		&.locked :global(.input) {
			background: $surface-muted;
			color: $text-muted;
			cursor: not-allowed;
		}
	}

	.diff-hint {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.5rem;
	}

	.hint-link {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		padding: 0;
		border: none;
		background: transparent;
		font-size: 0.75rem;
		cursor: pointer;

		&.apply {
			color: $warning;

			&:hover:not(:disabled) {
				color: hsl(25, 55%, 35%);
			}
		}

		&.revert {
			color: $text-muted;

			&:hover:not(:disabled) {
				color: $text;
			}
		}

		&:hover:not(:disabled) {
			text-decoration: underline;
		}

		&:disabled {
			opacity: 0.55;
			cursor: not-allowed;
		}
	}

	.hint-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
