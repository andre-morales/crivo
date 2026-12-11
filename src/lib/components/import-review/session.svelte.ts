/**
 * Svelte 5 reactive session controller managing triage tab, selection, row expansion,
 * and unchanged-field disclosure state for any multi-row import review modal.
 */
import { SvelteSet } from 'svelte/reactivity';

/**
 * Reactive state and actions exposed by `createImportReviewSession`.
 */
export interface ImportReviewSession<TTab extends string> {
	readonly activeTab: TTab;
	readonly selectedIds: ReadonlySet<number>;
	readonly selectedCount: number;
	readonly allVisibleSelected: boolean;
	readonly someVisibleSelected: boolean;
	readonly allVisibleExpanded: boolean;
	readonly hasVisibleRows: boolean;
	setTab: (tab: TTab) => void;
	isSelected: (id: number) => boolean;
	toggleSelect: (id: number) => void;
	toggleSelectVisible: () => void;
	isExpanded: (id: number) => boolean;
	toggleExpand: (id: number) => void;
	expandRow: (id: number) => void;
	toggleExpandVisible: () => void;
	isShowingUnchanged: (id: number) => boolean;
	toggleShowUnchanged: (id: number) => void;
	reset: () => void;
}

/**
 * Create a reactive import-review session with visible-tab-scoped select-all and expand-all
 * controls, starting with all rows unchecked and collapsed.
 */
export function createImportReviewSession<TTab extends string>(
	initialTab: TTab,
	getVisibleIds: (activeTab: TTab) => readonly number[]
): ImportReviewSession<TTab> {
	let activeTab = $state<TTab>(initialTab);
	// Uses SvelteSet for granular Svelte 5 reactivity without copying Sets on each toggle
	// (and satisfies svelte/prefer-svelte-reactivity).
	const selectedIds = new SvelteSet<number>();
	const expandedIds = new SvelteSet<number>();
	const showUnchangedIds = new SvelteSet<number>();

	const visibleIds = $derived(getVisibleIds(activeTab));
	const hasVisibleRows = $derived(visibleIds.length > 0);
	const visibleSelectedCount = $derived(visibleIds.filter((id) => selectedIds.has(id)).length);
	const allVisibleSelected = $derived(
		visibleIds.length > 0 && visibleSelectedCount === visibleIds.length
	);
	const someVisibleSelected = $derived(
		visibleSelectedCount > 0 && visibleSelectedCount < visibleIds.length
	);
	const allVisibleExpanded = $derived(
		visibleIds.length > 0 && visibleIds.every((id) => expandedIds.has(id))
	);

	function setTab(tab: TTab): void {
		activeTab = tab;
	}

	function isSelected(id: number): boolean {
		return selectedIds.has(id);
	}

	function toggleSelect(id: number): void {
		if (selectedIds.has(id)) {
			selectedIds.delete(id);
		} else {
			selectedIds.add(id);
		}
	}

	function toggleSelectVisible(): void {
		if (allVisibleSelected) {
			for (const id of visibleIds) {
				selectedIds.delete(id);
			}
		} else {
			for (const id of visibleIds) {
				selectedIds.add(id);
			}
		}
	}

	function isExpanded(id: number): boolean {
		return expandedIds.has(id);
	}

	function toggleExpand(id: number): void {
		if (expandedIds.has(id)) {
			expandedIds.delete(id);
		} else {
			expandedIds.add(id);
		}
	}

	function expandRow(id: number): void {
		expandedIds.add(id);
	}

	function toggleExpandVisible(): void {
		if (allVisibleExpanded) {
			for (const id of visibleIds) {
				expandedIds.delete(id);
			}
		} else {
			for (const id of visibleIds) {
				expandedIds.add(id);
			}
		}
	}

	function isShowingUnchanged(id: number): boolean {
		return showUnchangedIds.has(id);
	}

	function toggleShowUnchanged(id: number): void {
		if (showUnchangedIds.has(id)) {
			showUnchangedIds.delete(id);
		} else {
			showUnchangedIds.add(id);
		}
	}

	function reset(): void {
		activeTab = initialTab;
		selectedIds.clear();
		expandedIds.clear();
		showUnchangedIds.clear();
	}

	return {
		get activeTab() {
			return activeTab;
		},
		get selectedIds() {
			return selectedIds;
		},
		get selectedCount() {
			return selectedIds.size;
		},
		get allVisibleSelected() {
			return allVisibleSelected;
		},
		get someVisibleSelected() {
			return someVisibleSelected;
		},
		get allVisibleExpanded() {
			return allVisibleExpanded;
		},
		get hasVisibleRows() {
			return hasVisibleRows;
		},
		setTab,
		isSelected,
		toggleSelect,
		toggleSelectVisible,
		isExpanded,
		toggleExpand,
		expandRow,
		toggleExpandVisible,
		isShowingUnchanged,
		toggleShowUnchanged,
		reset
	};
}
