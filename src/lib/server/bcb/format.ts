import { addCalendarDays, parseIsoDate } from '#lib/finance/calendar';

/**
 * Convert ISO YYYY-MM-DD to BCB query format DD/MM/YYYY.
 */
export function isoToBrDate(iso: string): string {
	const { year, month, day } = parseIsoDate(iso);
	return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${String(year).padStart(4, '0')}`;
}

/**
 * Convert BCB response date DD/MM/YYYY to ISO YYYY-MM-DD.
 */
export function brDateToIso(br: string): string {
	const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br.trim());
	if (!match) {
		throw new Error(`Invalid BCB date format: "${br}"`);
	}
	return `${match[3]}-${match[2]}-${match[1]}`;
}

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
