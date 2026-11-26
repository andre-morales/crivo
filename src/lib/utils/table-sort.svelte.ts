/**
 * Svelte 5 reactive table sorting controller wrapping pure sortRows/toggleSort helpers.
 */
import {
	type SortColumn,
	type SortDirection,
	sortRows,
	type SortState,
	toggleSort
} from '#lib/utils/sort';

export interface SortControl<K extends string> {
	readonly key: K;
	readonly dir: SortDirection;
	toggle: (column: K) => void;
}

export interface TableSort<T, K extends string> extends SortControl<K> {
	readonly rows: T[];
}

/**
 * Create a reactive table sort controller from a row getter, column map, and initial sort state.
 */
export function createTableSort<T, K extends string>(
	getRows: () => readonly T[],
	columns: Record<K, SortColumn<T>>,
	initial: SortState<NoInfer<K>>
): TableSort<T, K> {
	let sortState = $state<SortState<K>>({ key: initial.key, dir: initial.dir });
	const sortedRows = $derived(sortRows(getRows(), columns, sortState));

	return {
		get key() {
			return sortState.key;
		},
		get dir() {
			return sortState.dir;
		},
		get rows() {
			return sortedRows;
		},
		toggle(column: K) {
			sortState = toggleSort(sortState, column, columns[column]);
		}
	};
}
