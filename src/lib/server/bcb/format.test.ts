import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import { buildDateChunks } from './format';

describe('BCB date chunking helper', () => {
	it('splits long date ranges into safe contiguous chunks without gaps or overlaps', () => {
		const chunks = buildDateChunks(toIsoDate('2020-01-01'), toIsoDate('2025-01-01'), 730);
		expect(chunks.length).toBe(3);
		expect(chunks[0].start).toBe('2020-01-01');
		expect(chunks[chunks.length - 1].end).toBe('2025-01-01');
		expect(chunks[0].end < chunks[1].start).toBe(true);
		expect(chunks[1].end < chunks[2].start).toBe(true);
	});
});
