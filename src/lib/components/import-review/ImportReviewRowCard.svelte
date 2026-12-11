<script lang="ts">
	import { ChevronDown, ChevronRight, ChevronUp } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		index: number;
		title: string;
		subtitle?: string | null;
		selected: boolean;
		expanded: boolean;
		disabled?: boolean;
		unchangedCount?: number;
		unchangedPreview?: string;
		showUnchanged?: boolean;
		onToggleSelect: () => void;
		onToggleExpand: () => void;
		onToggleShowUnchanged?: () => void;
		badges?: Snippet;
		headerMeta?: Snippet;
		metric?: Snippet;
		unchangedContent?: Snippet;
		footer?: Snippet;
		children: Snippet;
	}

	const {
		index,
		title,
		subtitle = null,
		selected,
		expanded,
		disabled = false,
		unchangedCount = 0,
		unchangedPreview = '',
		showUnchanged = false,
		onToggleSelect,
		onToggleExpand,
		onToggleShowUnchanged,
		badges,
		headerMeta,
		metric,
		unchangedContent,
		footer,
		children
	}: Props = $props();
</script>

<article class={['row-card', { selected, expanded }]}>
	<div class="head">
		<label class="check-cell">
			<input type="checkbox" checked={selected} {disabled} onchange={onToggleSelect} />
			<span class="row-index muted">#{index + 1}</span>
		</label>

		<button type="button" class="summary-trigger" onclick={onToggleExpand}>
			<span class="main">
				<span class="title-line">
					<span class="title">{title}</span>
					{#if badges}
						<span class="badges">{@render badges()}</span>
					{/if}
				</span>
				{#if subtitle}
					<span class="subtitle muted">{subtitle}</span>
				{/if}
			</span>

			{#if metric}
				<span class="metric">{@render metric()}</span>
			{/if}

			<span class="chevron muted">
				{#if expanded}
					<ChevronUp size={16} />
				{:else}
					<ChevronDown size={16} />
				{/if}
			</span>
		</button>

		{#if headerMeta}
			<div class="header-meta">
				{@render headerMeta()}
			</div>
		{/if}
	</div>

	{#if expanded}
		<div class="body">
			{@render children()}

			{#if unchangedCount > 0 && unchangedContent && onToggleShowUnchanged}
				<div class="unchanged-section">
					<button type="button" class="unchanged-toggle" onclick={onToggleShowUnchanged}>
						{#if showUnchanged}
							<ChevronDown size={14} />
							<span>
								Ocultar {unchangedCount}
								{unchangedCount === 1 ? 'campo inalterado' : 'campos inalterados'}
							</span>
						{:else}
							<ChevronRight size={14} />
							<span>
								Mostrar {unchangedCount}
								{unchangedCount === 1 ? 'campo inalterado' : 'campos inalterados'}
							</span>
							{#if unchangedPreview}
								<span class="unchanged-preview muted">({unchangedPreview})</span>
							{/if}
						{/if}
					</button>

					{#if showUnchanged}
						<div class="unchanged-body">
							{@render unchangedContent()}
						</div>
					{/if}
				</div>
			{/if}

			{#if footer}
				<div class="foot">
					{@render footer()}
				</div>
			{/if}
		</div>
	{/if}
</article>

<style lang="scss">
	@use 'tokens' as *;

	.row-card {
		border: 1px solid $border;
		border-radius: 8px;
		background: $surface;
		transition: border-color 0.12s ease;

		&.selected {
			border-color: $accent;
		}
	}

	.head {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.65rem 0.85rem;
	}

	.check-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		flex-shrink: 0;
		cursor: pointer;
		padding: 0.2rem 0.25rem 0.2rem 0;

		input[type='checkbox'] {
			margin: 0;
			accent-color: $accent;
			cursor: pointer;
		}
	}

	.row-index {
		font-size: 0.78rem;
		font-family: $font-mono;
		min-width: 1.5rem;
	}

	.summary-trigger {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.main {
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		min-width: 0;
		flex: 1;
	}

	.title-line {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.title {
		font-size: 0.9rem;
		font-weight: 700;
		color: $text;
	}

	.badges {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.subtitle {
		font-size: 0.78rem;
		font-family: $font-mono;
	}

	.metric {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.1rem;
		flex-shrink: 0;
		text-align: right;
	}

	.chevron {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.header-meta {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
	}

	.body {
		padding: 0.75rem 0.9rem 0.85rem;
		border-top: 1px solid $surface-muted;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.unchanged-section {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		padding-top: 0.25rem;
	}

	.unchanged-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		align-self: flex-start;
		padding: 0.2rem 0.35rem;
		margin-left: -0.35rem;
		border: none;
		border-radius: 4px;
		background: transparent;
		color: $text-muted;
		font: 600 0.8rem $font-sans;
		cursor: pointer;
		text-align: left;
		flex-wrap: wrap;

		&:hover {
			background: $surface-muted;
			color: $text;
		}
	}

	.unchanged-preview {
		font-weight: 400;
	}

	.unchanged-body {
		padding-top: 0.15rem;
	}

	.foot {
		padding-top: 0.55rem;
		border-top: 1px solid $surface-muted;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		flex-wrap: wrap;
		font-size: 0.78rem;
	}
</style>
