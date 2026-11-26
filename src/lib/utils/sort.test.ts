import type Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import { type SortColumn, sortRows, toggleSort } from '#lib/utils/sort';

interface SampleRow {
	id: number;
	name: string | null;
	amount: string | null;
	date: string | null;
}

type SampleKey = 'name' | 'amount' | 'date';

const columns: Record<SampleKey, SortColumn<SampleRow>> = {
	name: { kind: 'text', value: (r) => r.name },
	amount: { kind: 'decimal', value: (r) => r.amount },
	date: { kind: 'date', value: (r) => r.date }
};

describe('sortRows', () => {
	it('sorts pt-BR text case-insensitively with accents and natural numbers without mutating input', () => {
		const rows: SampleRow[] = [
			{ id: 1, name: 'CDB 10', amount: '10', date: '2026-01-01' },
			{ id: 2, name: 'ação Itaú', amount: '20', date: '2026-01-02' },
			{ id: 3, name: 'CDB 2', amount: '30', date: '2026-01-03' },
			{ id: 4, name: 'Ágio Fundo', amount: '40', date: '2026-01-04' }
		];
		const originalIds = rows.map((r) => r.id);

		const asc = sortRows(rows, columns, { key: 'name', dir: 'asc' });
		expect(asc.map((r) => r.name)).toEqual(['ação Itaú', 'Ágio Fundo', 'CDB 2', 'CDB 10']);
		expect(rows.map((r) => r.id)).toEqual(originalIds);

		const desc = sortRows(rows, columns, { key: 'name', dir: 'desc' });
		expect(desc.map((r) => r.name)).toEqual(['CDB 10', 'CDB 2', 'Ágio Fundo', 'ação Itaú']);
	});

	it('sorts exact decimal strings numerically rather than lexicographically', () => {
		const rows: SampleRow[] = [
			{ id: 1, name: 'A', amount: '9', date: null },
			{ id: 2, name: 'B', amount: '100.000001', date: null },
			{ id: 3, name: 'C', amount: '-100.5', date: null },
			{ id: 4, name: 'D', amount: '10.25', date: null }
		];

		const asc = sortRows(rows, columns, { key: 'amount', dir: 'asc' });
		expect(asc.map((r) => r.amount)).toEqual(['-100.5', '9', '10.25', '100.000001']);

		const desc = sortRows(rows, columns, { key: 'amount', dir: 'desc' });
		expect(desc.map((r) => r.amount)).toEqual(['100.000001', '10.25', '9', '-100.5']);
	});

	it('sorts ISO dates in ascending and descending order', () => {
		const rows: SampleRow[] = [
			{ id: 1, name: 'Mid', amount: '1', date: '2026-05-15' },
			{ id: 2, name: 'Early', amount: '2', date: '2025-12-01' },
			{ id: 3, name: 'Late', amount: '3', date: '2030-01-10' }
		];

		expect(sortRows(rows, columns, { key: 'date', dir: 'asc' }).map((r) => r.id)).toEqual([
			2, 1, 3
		]);
		expect(sortRows(rows, columns, { key: 'date', dir: 'desc' }).map((r) => r.id)).toEqual([
			3, 1, 2
		]);
	});

	it('always places null, undefined, and blank values at the bottom regardless of direction', () => {
		const rows: SampleRow[] = [
			{ id: 1, name: null, amount: null, date: null },
			{ id: 2, name: 'Beta', amount: '10', date: '2026-02-01' },
			{ id: 3, name: '   ', amount: '', date: '' },
			{ id: 4, name: 'Alfa', amount: '20', date: '2026-01-01' }
		];

		expect(sortRows(rows, columns, { key: 'amount', dir: 'asc' }).map((r) => r.id)).toEqual([
			2, 4, 1, 3
		]);
		expect(sortRows(rows, columns, { key: 'amount', dir: 'desc' }).map((r) => r.id)).toEqual([
			4, 2, 1, 3
		]);
		expect(sortRows(rows, columns, { key: 'name', dir: 'asc' }).map((r) => r.id)).toEqual([
			4, 2, 1, 3
		]);
		expect(sortRows(rows, columns, { key: 'name', dir: 'desc' }).map((r) => r.id)).toEqual([
			2, 4, 1, 3
		]);
	});

	it('sorts Decimal instances numerically with nulls always at the bottom', () => {
		interface DecimalRow {
			id: number;
			val: Decimal | null;
		}
		const decimalCols: Record<'val', SortColumn<DecimalRow>> = {
			val: { kind: 'decimal', value: (r) => r.val }
		};
		const rows: DecimalRow[] = [
			{ id: 1, val: d('9') },
			{ id: 2, val: null },
			{ id: 3, val: d('100.25') },
			{ id: 4, val: d('-10.5') }
		];

		expect(sortRows(rows, decimalCols, { key: 'val', dir: 'asc' }).map((r) => r.id)).toEqual([
			4, 1, 3, 2
		]);
		expect(sortRows(rows, decimalCols, { key: 'val', dir: 'desc' }).map((r) => r.id)).toEqual([
			3, 1, 4, 2
		]);
	});

	it('preserves relative order on ties', () => {
		const rows: SampleRow[] = [
			{ id: 1, name: 'First', amount: '100', date: null },
			{ id: 2, name: 'Second', amount: '100', date: null },
			{ id: 3, name: 'Third', amount: '50', date: null }
		];

		expect(sortRows(rows, columns, { key: 'amount', dir: 'desc' }).map((r) => r.id)).toEqual([
			1, 2, 3
		]);
	});
});

describe('toggleSort', () => {
	it('flips direction when toggling the active column', () => {
		const flippedDesc = toggleSort({ key: 'name', dir: 'asc' }, 'name', { kind: 'text' });
		expect(flippedDesc).toEqual({ key: 'name', dir: 'desc' });

		const flippedAsc = toggleSort(flippedDesc, 'name', { kind: 'text' });
		expect(flippedAsc).toEqual({ key: 'name', dir: 'asc' });
	});

	it('defaults to asc for text/date, desc for decimal, and respects custom defaultDir', () => {
		expect(
			toggleSort<SampleKey>({ key: 'name', dir: 'asc' }, 'amount', { kind: 'decimal' })
		).toEqual({
			key: 'amount',
			dir: 'desc'
		});
		expect(toggleSort<SampleKey>({ key: 'amount', dir: 'desc' }, 'date', { kind: 'date' })).toEqual(
			{
				key: 'date',
				dir: 'asc'
			}
		);
		expect(
			toggleSort<SampleKey>({ key: 'amount', dir: 'desc' }, 'name', {
				kind: 'text',
				defaultDir: 'desc'
			})
		).toEqual({
			key: 'name',
			dir: 'desc'
		});
	});
});
