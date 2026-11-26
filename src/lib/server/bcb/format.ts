import { addCalendarDays } from '#lib/utils/date';

/**
 * Split [startIso, endIso] into inclusive chunks of at most maxDays calendar days.
 */
export function buildDateChunks(
	startIso: string,
	endIso: string,
	maxDays: number
): Array<{ start: string; end: string }> {
	if (startIso > endIso) return [];
	const chunks: Array<{ start: string; end: string }> = [];
	let cursor = startIso;
	while (cursor <= endIso) {
		const candidateEnd = addCalendarDays(cursor, maxDays - 1);
		const chunkEnd = candidateEnd < endIso ? candidateEnd : endIso;
		chunks.push({ start: cursor, end: chunkEnd });
		if (chunkEnd >= endIso) break;
		cursor = addCalendarDays(chunkEnd, 1);
	}
	return chunks;
}
