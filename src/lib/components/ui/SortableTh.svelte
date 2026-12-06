<script lang="ts" generics="K extends string">
	import type { Snippet } from 'svelte';
	import type { SortControl } from '#lib/utils/table-sort.svelte';

	const {
		sort,
		column,
		align = 'left',
		children
	}: {
		sort: SortControl<K>;
		column: K;
		align?: 'left' | 'right';
		children: Snippet;
	} = $props();

	const isActive = $derived(sort.key === column);

	const sortIcon = $derived.by(() => {
		if (!isActive) return '⇅';
		return sort.dir === 'asc' ? '↑' : '↓';
	});
</script>

<th class:num-right={align === 'right'}>
	<button
		type="button"
		class="sort-btn"
		class:sort-btn--active={isActive}
		onclick={async () => sort.toggle(column)}
	>
		<span>{@render children()}</span>
		<span class="sort-icon">{sortIcon}</span>
	</button>
</th>

<style lang="scss">
	@use 'tokens' as *;

	.sort-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		background: transparent;
		border: none;
		padding: 0;
		margin: 0;
		font: inherit;
		color: inherit;
		text-transform: inherit;
		letter-spacing: inherit;
		cursor: pointer;
		text-align: inherit;
	}

	.sort-btn:hover {
		color: $text;
	}

	.sort-btn:focus-visible {
		outline: 2px solid $accent;
		outline-offset: 2px;
		border-radius: 3px;
	}

	.sort-btn--active {
		color: $accent;
	}

	.sort-icon {
		font-size: 0.78rem;
		line-height: 1;
		opacity: 0.35;
		flex-shrink: 0;
	}

	.sort-btn:hover .sort-icon {
		opacity: 0.75;
	}

	.sort-btn--active .sort-icon {
		opacity: 1;
	}
</style>
