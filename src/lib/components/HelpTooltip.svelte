<script lang="ts">
	import type { Snippet } from 'svelte';

	const { children, label = 'Ajuda' }: { children: Snippet; label?: string } = $props();
</script>

<span class="help-tip">
	<button type="button" class="help-tip__trigger" aria-label={label}>?</button>
	<span class="help-tip__bubble" role="tooltip">{@render children()}</span>
</span>

<style>
	.help-tip {
		position: relative;
		display: inline-flex;
		align-items: center;
		vertical-align: middle;
		margin-left: 0.3rem;
	}

	.help-tip__trigger {
		width: 1.1rem;
		height: 1.1rem;
		padding: 0;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-muted);
		color: var(--text-muted);
		font-size: 0.72rem;
		font-weight: 700;
		line-height: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: help;
	}

	.help-tip__trigger:hover,
	.help-tip__trigger:focus-visible {
		border-color: var(--accent);
		color: var(--accent);
		background: var(--accent-soft);
		outline: none;
	}

	.help-tip__bubble {
		position: absolute;
		left: 50%;
		bottom: calc(100% + 0.45rem);
		transform: translateX(-50%);
		width: max-content;
		max-width: 280px;
		padding: 0.55rem 0.7rem;
		border-radius: 6px;
		border: 1px solid var(--border);
		background: var(--text);
		color: #ffffff;
		font-size: 0.78rem;
		font-weight: 400;
		line-height: 1.4;
		text-transform: none;
		letter-spacing: normal;
		white-space: normal;
		box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
		transition: opacity 0.12s ease;
		z-index: 30;
	}

	.help-tip:hover .help-tip__bubble,
	.help-tip:focus-within .help-tip__bubble {
		opacity: 1;
		visibility: visible;
	}
</style>
