<script lang="ts" generics="K extends string">
	import PopoverMenu from '#lib/components/ui/PopoverMenu.svelte';

	interface Props {
		columns: ReadonlyArray<{ key: K; label: string }>;
		hidden: readonly K[];
		onChange: (hidden: K[]) => void | Promise<void>;
		size?: 'lg' | 'md' | 'sm';
	}

	const { columns, hidden, onChange, size = 'md' }: Props = $props();

	const visibleCount = $derived(columns.filter((col) => !hidden.includes(col.key)).length);
	const hasHidden = $derived(visibleCount < columns.length);

	/**
	 * Toggle visibility for a single column and emit the updated hidden list in canonical order.
	 */
	async function toggleColumn(key: K): Promise<void> {
		const isHidden = hidden.includes(key);
		const nextHidden = columns
			.filter((col) => (col.key === key ? !isHidden : hidden.includes(col.key)))
			.map((col) => col.key);
		await onChange(nextHidden);
	}

	/**
	 * Restore all columns to visible.
	 */
	async function showAll(): Promise<void> {
		await onChange([]);
	}
</script>

<PopoverMenu active={hasHidden} {size}>
	{#snippet trigger()}
		<span>Colunas</span>
		{#if hasHidden}
			<span class="popover-count num">{visibleCount}/{columns.length}</span>
		{/if}
	{/snippet}

	<div class="popover-list">
		{#each columns as col (col.key)}
			<label class="popover-item">
				<input
					type="checkbox"
					checked={!hidden.includes(col.key)}
					onchange={async () => toggleColumn(col.key)}
				/>
				<span>{col.label}</span>
			</label>
		{/each}
	</div>

	{#if hasHidden}
		<div class="popover-footer">
			<button type="button" class="btn btn--text btn--sm popover-reset" onclick={showAll}>
				Mostrar todas
			</button>
		</div>
	{/if}
</PopoverMenu>
