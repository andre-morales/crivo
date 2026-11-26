import { asc, desc, eq, sql } from 'drizzle-orm';
import { addCalendarDays, parseIsoDate, utcDateToIso } from '#lib/finance/calendar';
import { d, HUNDRED, toStorageString } from '#lib/finance/decimal';
import type { CrivoDb } from '#lib/server/db';
import {
	INDEX_NAMES,
	indexRates,
	transactions,
	type IndexName,
	type IndexPeriodType
} from '#lib/server/db/schema';
import { brDateToIso, buildDateChunks, isoToBrDate } from './format';

export interface BcbSeriesConfig {
	indexName: IndexName;
	seriesCode: number;
	periodType: IndexPeriodType;
}

export const BCB_SERIES: Record<IndexName, BcbSeriesConfig> = {
	CDI: { indexName: 'CDI', seriesCode: 12, periodType: 'DAILY' },
	SELIC: { indexName: 'SELIC', seriesCode: 11, periodType: 'DAILY' },
	IPCA: { indexName: 'IPCA', seriesCode: 433, periodType: 'MONTHLY' }
};

export interface BcbRawRow {
	data: string; // DD/MM/YYYY
	valor: string; // Percentage string, e.g. "0.043739" for 0.043739%
}

export interface IndexSyncResult {
	indexName: IndexName;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: string;
	toDate: string;
	error?: string;
}

export interface IndexSyncStatus {
	indexName: IndexName;
	periodType: IndexPeriodType;
	count: number;
	earliestDate: string | null;
	latestDate: string | null;
	lastFetchedAt: string | null;
}

interface NormalizedRateRow {
	date: string;
	value: string;
}

const MAX_CHUNK_DAYS = 730; // ~2 years to avoid BCB SGS timeouts / 10y rejection
const DEFAULT_LOOKBACK_YEARS = 3;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Build the BCB SGS JSON query URL for a series and inclusive ISO date window.
 */
function buildBcbSeriesUrl(seriesCode: number, startIso: string, endIso: string): string {
	const BCB_SGS_BASE_URL = 'https://api.bcb.gov.br/dados/serie';
	return `${BCB_SGS_BASE_URL}/bcdata.sgs.${seriesCode}/dados?formato=json&dataInicial=${isoToBrDate(startIso)}&dataFinal=${isoToBrDate(endIso)}`;
}

/**
 * Sync all supported BCB indices (CDI, SELIC, IPCA).
 */
export async function syncAllBcbIndices(
	db: CrivoDb,
	options?: { fromDate?: string }
): Promise<IndexSyncResult[]> {
	const results: IndexSyncResult[] = [];
	for (const indexName of INDEX_NAMES) {
		results.push(await syncBcbIndex(db, indexName, options));
	}
	return results;
}

/**
 * Sync a single BCB SGS index into SQLite.
 * Gracefully catches network/API errors and returns ok: false without throwing.
 */
export async function syncBcbIndex(
	db: CrivoDb,
	indexName: IndexName,
	options?: { fromDate?: string }
): Promise<IndexSyncResult> {
	const config = BCB_SERIES[indexName];
	const todayIso = utcDateToIso(new Date());
	const fromDate = resolveSyncStartDate(db, config, options?.fromDate);

	if (fromDate > todayIso) {
		return { indexName, ok: true, insertedOrUpdated: 0, fromDate, toDate: todayIso };
	}

	try {
		const chunks = buildDateChunks(fromDate, todayIso, MAX_CHUNK_DAYS);
		const normalizedRows: NormalizedRateRow[] = [];

		for (const chunk of chunks) {
			const url = buildBcbSeriesUrl(config.seriesCode, chunk.start, chunk.end);
			const rows = await fetchBcbChunk(url, indexName);
			normalizedRows.push(...rows);
		}

		upsertIndexRates(db, indexName, config.periodType, normalizedRows);

		return {
			indexName,
			ok: true,
			insertedOrUpdated: normalizedRows.length,
			fromDate,
			toDate: todayIso
		};
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return {
			indexName,
			ok: false,
			insertedOrUpdated: 0,
			fromDate,
			toDate: todayIso,
			error: message
		};
	}
}

/**
 * Summarize cached index coverage for the Settings UI and staleness checks.
 */
export function getIndexSyncStatus(db: CrivoDb): IndexSyncStatus[] {
	const rows = db
		.select({
			indexName: indexRates.indexName,
			count: sql<number>`count(*)`,
			earliestDate: sql<string | null>`min(${indexRates.date})`,
			latestDate: sql<string | null>`max(${indexRates.date})`,
			lastFetchedAt: sql<string | null>`max(${indexRates.fetchedAt})`
		})
		.from(indexRates)
		.groupBy(indexRates.indexName)
		.all();

	const byName = new Map(rows.map((r) => [r.indexName, r]));

	return INDEX_NAMES.map((indexName) => {
		const entry = byName.get(indexName);
		return {
			indexName,
			periodType: BCB_SERIES[indexName].periodType,
			count: Number(entry?.count ?? 0),
			earliestDate: entry?.earliestDate ?? null,
			latestDate: entry?.latestDate ?? null,
			lastFetchedAt: entry?.lastFetchedAt ?? null
		};
	});
}

/**
 * Determine the inclusive start date (YYYY-MM-DD) for syncing a BCB series,
 * following a 4-tier priority order:
 *
 * 1. Explicit `explicitFromDate` override (e.g., manual backfill or tests).
 * 2. Delta from the latest cached row in `index_rates`:
 *    - Daily series (CDI, SELIC): starts at `latestDate + 1 day` to avoid re-fetching already stored days.
 *    - Monthly series (IPCA): starts at `latestDate` (not +1) because BCB publishes monthly rows anchored
 *      to the 1st of the month and may revise or append the next release cleanly via upsert.
 * 3. First sync with existing ledger data: starts 90 days before the earliest transaction date
 *    so IPCA-linked titles with a 1–2 month index lag still have full historical coverage.
 * 4. First sync on an empty portfolio: falls back to `DEFAULT_LOOKBACK_YEARS` (3 years) prior
 *    to `todayIso` (clamping Feb 29 → Feb 28 on non-leap target years).
 */
function resolveSyncStartDate(
	db: CrivoDb,
	config: BcbSeriesConfig,
	explicitFromDate?: string
): string {
	if (explicitFromDate) return explicitFromDate;

	const latestRow = db
		.select({ date: indexRates.date })
		.from(indexRates)
		.where(eq(indexRates.indexName, config.indexName))
		.orderBy(desc(indexRates.date))
		.limit(1)
		.get();

	if (latestRow?.date) {
		// Re-query latest month for monthly series (IPCA) to pick up revisions or the next release
		return config.periodType === 'MONTHLY' ? latestRow.date : addCalendarDays(latestRow.date, 1);
	}

	const earliestTx = db
		.select({ date: transactions.date })
		.from(transactions)
		.orderBy(asc(transactions.date))
		.limit(1)
		.get();

	if (earliestTx?.date) {
		return addCalendarDays(earliestTx.date, -90);
	}

	const todayIso = utcDateToIso(new Date());
	const { year, month, day } = parseIsoDate(todayIso);
	const lookbackYear = year - DEFAULT_LOOKBACK_YEARS;
	const safeDay = month === 2 && day === 29 ? 28 : day;
	return `${String(lookbackYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * Fetch a single BCB SGS date-window chunk with timeout and normalize rows to ISO/decimal.
 */
async function fetchBcbChunk(url: string, indexName: IndexName): Promise<NormalizedRateRow[]> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

	let response: Response;
	try {
		response = await fetch(url, {
			headers: { Accept: 'application/json' },
			signal: controller.signal
		});
	} finally {
		clearTimeout(timer);
	}

	if (!response.ok) {
		// BCB returns 404 when a date window has zero published observations (e.g. weekend/holiday delta)
		if (response.status === 404) return [];
		throw new Error(`BCB API HTTP ${response.status} for ${indexName}`);
	}

	const payload = (await response.json()) as unknown;
	if (!Array.isArray(payload)) {
		throw new Error(`Unexpected BCB payload for ${indexName}`);
	}

	const rows: NormalizedRateRow[] = [];
	for (const item of payload as BcbRawRow[]) {
		if (!item?.data || item.valor === undefined || item.valor === null || item.valor === '') {
			continue;
		}
		rows.push({
			date: brDateToIso(item.data),
			value: normalizeBcbValue(String(item.valor))
		});
	}
	return rows;
}

/**
 * Idempotently upsert normalized BCB rate rows into index_rates inside a single transaction.
 */
function upsertIndexRates(
	db: CrivoDb,
	indexName: IndexName,
	periodType: IndexPeriodType,
	rows: NormalizedRateRow[]
): void {
	if (rows.length === 0) return;

	const nowIso = new Date().toISOString();
	db.transaction((tx) => {
		for (const row of rows) {
			tx.insert(indexRates)
				.values({
					indexName,
					date: row.date,
					value: row.value,
					periodType,
					source: 'BCB_SGS',
					fetchedAt: nowIso
				})
				.onConflictDoUpdate({
					target: [indexRates.indexName, indexRates.date],
					set: {
						value: row.value,
						source: 'BCB_SGS',
						fetchedAt: nowIso
					}
				})
				.run();
		}
	});
}

/**
 * Normalize a raw BCB percentage string (e.g. "0.043739" = 0.043739%)
 * into a decimal fraction string ("0.00043739").
 */
function normalizeBcbValue(rawPercent: string): string {
	return toStorageString(d(rawPercent.trim()).div(HUNDRED), 10);
}
