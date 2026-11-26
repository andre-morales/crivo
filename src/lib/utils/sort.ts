/**
 * Pure, type-safe table sorting utilities supporting Portuguese text,
 * ISO dates, and exact Decimal numbers (missing values always sort last).
 */
import { d } from '#lib/finance/decimal';

export type SortDirection = 'asc' | 'desc';
export type SortKind = 'text' | 'decimal' | 'date';

export interface SortColumn<T> {
	value: (row: T) => string | null | undefined;
	kind: SortKind;
	defaultDir?: SortDirection;
}

export interface SortState<K extends string> {
	key: K;
	dir: SortDirection;
}

const ptBrCollator = new Intl.Collator('pt-BR', {
	sensitivity: 'base',
	numeric: true
});

/**
 * Return a new array of rows sorted by the active column and direction.
 * Never mutates the input array; missing values always sort to the bottom.
 */
export function sortRows<T, K extends string>(
	rows: readonly T[],
	columns: Record<K, SortColumn<T>>,
	state: SortState<K>
): T[] {
	const column = columns[state.key];
	return [...rows].sort((a, b) =>
		compareColumnValues(column.value(a), column.value(b), column.kind, state.dir)
	);
}

/**
 * Compute the next sort state when a column header is activated.
 * Clicking the active column flips direction; clicking a new column uses its default direction.
 */
export function toggleSort<K extends string>(
	current: SortState<K>,
	column: K,
	def: { kind: SortKind; defaultDir?: SortDirection }
): SortState<K> {
	if (current.key === column) {
		return {
			key: column,
			dir: current.dir === 'asc' ? 'desc' : 'asc'
		};
	}

	return {
		key: column,
		dir: getDefaultDirection(def)
	};
}

/**
 * Compare two nullable cell values for the given kind and direction.
 * Missing values (`null`, `undefined`, or blank strings) always sort last.
 */
function compareColumnValues(
	rawA: string | null | undefined,
	rawB: string | null | undefined,
	kind: SortKind,
	dir: SortDirection
): number {
	const missingA = isMissingValue(rawA);
	const missingB = isMissingValue(rawB);

	if (missingA && missingB) return 0;
	if (missingA) return 1;
	if (missingB) return -1;

	let cmp: number;
	if (kind === 'decimal') {
		cmp = d(rawA).comparedTo(d(rawB));
	} else if (kind === 'date') {
		cmp = rawA.localeCompare(rawB);
	} else {
		cmp = ptBrCollator.compare(rawA, rawB);
	}

	if (cmp === 0) return 0;
	return dir === 'asc' ? cmp : -cmp;
}

/**
 * Check whether a cell sort value should be treated as missing.
 */
function isMissingValue(value: string | null | undefined): value is null | undefined {
	return value === null || value === undefined || value.trim() === '';
}

/**
 * Resolve the initial sort direction for a column when first activated.
 */
function getDefaultDirection(def: { kind: SortKind; defaultDir?: SortDirection }): SortDirection {
	if (def.defaultDir) return def.defaultDir;
	return def.kind === 'decimal' ? 'desc' : 'asc';
}
