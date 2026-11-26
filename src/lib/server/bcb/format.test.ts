import { describe, expect, it } from 'vitest';
import { brDateToIso, buildDateChunks, isoToBrDate } from './format';

describe('BCB date formatting & chunking helpers', () => {
	it('converts between ISO and BCB DD/MM/YYYY dates', () => {
		expect(isoToBrDate('2025-01-15')).toBe('15/01/2025');
		expect(brDateToIso('15/01/2025')).toBe('2025-01-15');
		expect(() => brDateToIso('2025-01-15')).toThrow();
	});

	it('splits long ranges into bounded inclusive chunks', () => {
		const chunks = buildDateChunks('2020-01-01', '2025-01-01', 730);
		expect(chunks.length).toBe(3);
		expect(chunks[0].start).toBe('2020-01-01');
		expect(chunks[chunks.length - 1].end).toBe('2025-01-01');
		expect(buildDateChunks('2025-01-10', '2025-01-01', 730)).toEqual([]);
	});
});
