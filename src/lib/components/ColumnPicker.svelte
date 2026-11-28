<script lang="ts" generics="K extends string">
	interface Props {
		columns: ReadonlyArray<{ key: K; label: string }>;
		hidden: readonly K[];
		onChange: (hidden: K[]) => void | Promise<void>;
	}

	const { columns, hidden, onChange }: Props = $props();

	let open = $state(false);
	let rootEl = $state<HTMLDivElement | null>(null);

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

	/**
	 * Close the dropdown when clicking outside the component.
	 */
	function handleWindowClick(event: MouseEvent): void {
		if (open && rootEl && event.target instanceof Node && !rootEl.contains(event.target)) {
			open = false;
		}
	}

	/**
	 * Close the dropdown on Escape.
	 */
	function handleWindowKeydown(event: KeyboardEvent): void {
		if (open && event.key === 'Escape') {
			open = false;
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<div class="column-picker" bind:this={rootEl}>
	<button
		type="button"
		class="btn btn--outlined btn--sm column-picker__trigger"
		class:column-picker__trigger--active={open || hasHidden}
		onclick={() => (open = !open)}
	>
		<span>Colunas</span>
		{#if hasHidden}
			<span class="column-picker__count num">{visibleCount}/{columns.length}</span>
		{/if}
		<span class="column-picker__caret">▾</span>
	</button>

	{#if open}
		<div class="column-picker__menu">
			<div class="column-picker__list">
				{#each columns as col (col.key)}
					<label class="column-picker__item">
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
				<div class="column-picker__footer">
					<button
						type="button"
						class="btn btn--text btn--sm column-picker__reset"
						onclick={showAll}
					>
						Mostrar todas
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.column-picker {
		position: relative;
		display: inline-block;
	}

	.column-picker__trigger--active {
		border-color: var(--accent);
		color: var(--accent);
		background: var(--accent-soft);
	}

	.column-picker__count {
		font-size: 0.78rem;
		font-weight: 600;
	}

	.column-picker__caret {
		font-size: 0.72rem;
		line-height: 1;
	}

	.column-picker__menu {
		position: absolute;
		right: 0;
		top: calc(100% + 0.35rem);
		z-index: 25;
		min-width: 215px;
		padding: 0.45rem;
		border-radius: var(--radius);
		border: 1px solid var(--border);
		background: var(--surface);
		box-shadow: 0 10px 25px rgba(15, 23, 42, 0.12);
	}

	.column-picker__list {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.column-picker__item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.45rem;
		border-radius: 5px;
		font-size: 0.85rem;
		color: var(--text);
		cursor: pointer;
		user-select: none;
	}

	.column-picker__item:hover {
		background: var(--surface-muted);
	}

	.column-picker__item input[type='checkbox'] {
		margin: 0;
		accent-color: var(--accent);
		cursor: pointer;
	}

	.column-picker__footer {
		margin-top: 0.35rem;
		padding-top: 0.35rem;
		border-top: 1px solid var(--border);
	}

	.column-picker__reset {
		width: 100%;
		justify-content: center;
	}
</style>
