<script lang="ts">
	import { File, FileCode, FileImage, FileSpreadsheet, FileText, X } from '@lucide/svelte';

	type IconKind = 'spreadsheet' | 'image' | 'code' | 'document' | 'generic';

	interface Props {
		filename: string;
		sizeBytes: number;
		mimeType?: string | null;
		layout?: 'inline' | 'block';
		tone?: 'default' | 'on-accent';
		disabled?: boolean;
		onRemove?: () => void;
	}

	const SPREADSHEET_EXTS = new Set(['.csv', '.xls', '.xlsx', '.ods']);
	const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
	const CODE_EXTS = new Set(['.json', '.xml', '.html', '.htm']);
	const DOCUMENT_EXTS = new Set(['.pdf', '.doc', '.docx', '.odt', '.txt', '.md', '.rtf']);

	const {
		filename,
		sizeBytes,
		mimeType = null,
		layout = 'inline',
		tone = 'default',
		disabled = false,
		onRemove
	}: Props = $props();

	const iconKind = $derived(resolveIconKind(filename, mimeType));
	const sizeLabel = $derived(formatFileSize(sizeBytes));

	function resolveIconKind(name: string, rawMime: string | null): IconKind {
		const mime = rawMime?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
		if (mime) {
			if (mime === 'text/csv' || mime.includes('spreadsheet') || mime.includes('excel')) {
				return 'spreadsheet';
			}
			if (mime.startsWith('image/')) {
				return 'image';
			}
			if (mime === 'application/json' || mime === 'text/html' || mime.endsWith('/xml')) {
				return 'code';
			}
			if (
				mime === 'application/pdf' ||
				mime.includes('word') ||
				mime.includes('opendocument.text') ||
				mime === 'text/plain' ||
				mime === 'text/markdown' ||
				mime.endsWith('/rtf')
			) {
				return 'document';
			}
		}

		const trimmed = name.trim().toLowerCase();
		const dot = trimmed.lastIndexOf('.');
		const ext = dot > 0 && dot < trimmed.length - 1 ? trimmed.slice(dot) : '';

		if (SPREADSHEET_EXTS.has(ext)) return 'spreadsheet';
		if (IMAGE_EXTS.has(ext)) return 'image';
		if (CODE_EXTS.has(ext)) return 'code';
		if (DOCUMENT_EXTS.has(ext)) return 'document';
		return 'generic';
	}

	function formatFileSize(bytes: number): string {
		if (bytes >= 1024 * 1024) {
			return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
		}
		return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	}
</script>

<span
	class={[
		'chip',
		{
			block: layout === 'block',
			removable: onRemove !== undefined,
			'on-accent': tone === 'on-accent'
		}
	]}
>
	<span class="icon">
		{#if iconKind === 'spreadsheet'}
			<FileSpreadsheet size={15} />
		{:else if iconKind === 'image'}
			<FileImage size={15} />
		{:else if iconKind === 'code'}
			<FileCode size={15} />
		{:else if iconKind === 'document'}
			<FileText size={15} />
		{:else}
			<File size={15} />
		{/if}
	</span>

	<span class="name" title={filename}>{filename}</span>
	<span class="size num">{sizeLabel}</span>

	{#if onRemove}
		<button
			type="button"
			class="btn btn--icon btn--sm"
			title="Remover documento"
			{disabled}
			onclick={onRemove}
		>
			<X size={14} />
		</button>
	{/if}
</span>

<style lang="scss">
	@use 'tokens' as *;

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.3rem 0.65rem;
		border: 1px solid $border;
		border-radius: $card-radius;
		background: $surface-muted;
		color: $text;
		font-size: 0.84rem;
		max-width: 100%;

		&.removable {
			padding-right: 0.35rem;
		}

		&.block {
			display: flex;
			width: 100%;

			.name {
				flex: 1;
				max-width: none;
			}
		}

		&.on-accent {
			background: rgba(255, 255, 255, 0.16);
			border-color: rgba(255, 255, 255, 0.32);
			color: $surface;

			.icon,
			.size {
				color: rgba(255, 255, 255, 0.85);
			}
		}
	}

	.icon {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		color: $text-muted;
	}

	.name {
		max-width: 280px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 500;
	}

	.size {
		font-size: 0.78rem;
		color: $text-muted;
		white-space: nowrap;
		flex-shrink: 0;
	}
</style>
