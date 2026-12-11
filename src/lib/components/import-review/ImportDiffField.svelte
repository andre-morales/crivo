<script lang="ts">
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
</script>

<div class={['diff-field', { 'span-2': span2 }]}>
	<div class="field-head">
		<span class="label-group">
			<span class="label">{label}</span>
			{#if tooltip}
				<HelpTooltip placement={tooltipPlacement}>
					{@render tooltip()}
				</HelpTooltip>
			{/if}
			{#if state === 'custom'}
				<span class="edited-tag">Editado</span>
			{/if}
		</span>

		{#if hasDiff && onSelectKeep && onSelectAi}
			<div class="source-switch">
				<button
					type="button"
					class={['switch-btn', { active: state === 'keep' }]}
					{disabled}
					onclick={onSelectKeep}
				>
					Atual
				</button>
				<button
					type="button"
					class={['switch-btn ai-btn', { active: state === 'ai' }]}
					{disabled}
					onclick={onSelectAi}
				>
					Novo
				</button>
			</div>
		{/if}
	</div>

	<div class={['control', state]}>
		{@render children()}
	</div>

	{#if hasDiff}
		<div class="compare-line muted">
			{#if onSelectKeep}
				<button
					type="button"
					class={['cmp-btn', { active: state === 'keep' }]}
					{disabled}
					onclick={onSelectKeep}
				>
					Atual: {dbDisplay}{#if dbMetaNote}
						({dbMetaNote}){/if}
				</button>
			{:else}
				<span>
					Atual: {dbDisplay}{#if dbMetaNote}
						({dbMetaNote}){/if}
				</span>
			{/if}
			<span class="sep">·</span>
			{#if onSelectAi}
				<button
					type="button"
					class={['cmp-btn ai-cmp', { active: state === 'ai' }]}
					{disabled}
					onclick={onSelectAi}
				>
					Novo: {aiDisplay}
				</button>
			{:else}
				<span>Novo: {aiDisplay}</span>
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
		min-width: 0;
	}

	.field-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		min-height: 22px;
	}

	.label-group {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
	}

	.label {
		font-size: 0.78rem;
		font-weight: 600;
		color: $text-muted;
	}

	.edited-tag {
		font-size: 0.7rem;
		font-weight: 600;
		padding: 0.05rem 0.35rem;
		border-radius: 999px;
		background: #eff6ff;
		color: $info;
	}

	.source-switch {
		display: inline-flex;
		align-items: stretch;
		padding: 1px;
		gap: 1px;
		border: 1px solid $border;
		border-radius: 5px;
		background: $surface-muted;
		flex-shrink: 0;
	}

	.switch-btn {
		padding: 0.14rem 0.45rem;
		border: none;
		border-radius: 4px;
		background: transparent;
		color: $text-muted;
		font: 600 0.72rem $font-sans;
		line-height: 1.1;
		cursor: pointer;
		white-space: nowrap;

		&:hover:not(:disabled) {
			color: $text;
		}

		&.active {
			background: $surface;
			color: $text;
			box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
		}

		&.ai-btn.active {
			background: #fffbeb;
			color: $warning;
		}

		&:disabled {
			opacity: 0.55;
			cursor: not-allowed;
		}
	}

	.control {
		display: flex;
		width: 100%;

		:global(.input) {
			width: 100%;
		}

		&.ai :global(.input) {
			background: #fffbeb;
			border-color: #d9a05b;
		}

		&.custom :global(.input) {
			background: #eff6ff;
			border-color: $info;
		}

		&.locked :global(.input) {
			background: $surface-muted;
			color: $text-muted;
			cursor: not-allowed;
		}
	}

	.compare-line {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0.15rem 0.35rem;
		font-size: 0.74rem;
		line-height: 1.3;
	}

	.sep {
		opacity: 0.6;
	}

	.cmp-btn {
		padding: 0;
		border: none;
		background: transparent;
		color: $text-muted;
		font: inherit;
		cursor: pointer;
		text-align: left;
		word-break: break-word;

		&:hover:not(:disabled) {
			color: $text;
			text-decoration: underline;
		}

		&.active {
			color: $text;
			font-weight: 600;
		}

		&.ai-cmp.active {
			color: $warning;
		}

		&:disabled {
			cursor: default;
		}
	}
</style>
