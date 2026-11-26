/**
 * Server-side Yahoo Finance benchmark synchronization and SQLite cache status service.
 */
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { CrivoDb } from '#lib/server/db';
import { benchmarkPrices, type MarketBenchmarkId, transactions } from '#lib/server/db/schema';
import { addCalendarDays, getTodayIsoDate, parseIsoDate, utcDateToIso } from '#lib/utils/date';
import { fetchYahooDailySeries } from './client';

const DEFAULT_LOOKBACK_YEARS = 3;
const DELTA_OVERLAP_DAYS = 3;

export interface YahooBenchmarkConfig {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	useAdjClose: boolean;
}

export const YAHOO_BENCHMARKS: readonly YahooBenchmarkConfig[] = [
	{
		benchmarkId: 'IBOV',
		label: 'IBOV',
		symbol: '^BVSP',
		useAdjClose: false
	},
	{
		benchmarkId: 'IFIX',
		label: 'IFIX (XFIX11)',
		symbol: 'XFIX11.SA',
		useAdjClose: true
	},
	{
		benchmarkId: 'IVVB11',
		label: 'IVVB11',
		symbol: 'IVVB11.SA',
		useAdjClose: true
	}
];

export interface YahooBenchmarkSyncResult {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: string;
	toDate: string;
	error?: string;
}

export interface YahooBenchmarkSyncStatus {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	count: number;
	earliestDate: string | null;
	latestDate: string | null;
	lastFetchedAt: string | null;
}

/**
 * Sync all active market benchmarks configured in `YAHOO_BENCHMARKS`.
 */
export async function syncAllYahooBenchmarks(
	db: CrivoDb,
	options?: { fromDate?: string }
): Promise<YahooBenchmarkSyncResult[]> {
	const results: YahooBenchmarkSyncResult[] = [];
	for (const config of YAHOO_BENCHMARKS) {
		results.push(await syncYahooBenchmark(db, config.benchmarkId, options));
	}
	return results;
}

/**
 * Sync a single Yahoo Finance benchmark into SQLite `benchmark_prices`.
 * Gracefully catches network/API errors and returns `ok: false` without throwing.
 */
export async function syncYahooBenchmark(
	db: CrivoDb,
	benchmarkId: MarketBenchmarkId,
	options?: { fromDate?: string }
): Promise<YahooBenchmarkSyncResult> {
	const config = YAHOO_BENCHMARKS.find((item) => item.benchmarkId === benchmarkId);
	if (!config) {
		const today = getTodayIsoDate();
		return {
			benchmarkId,
			label: benchmarkId,
			symbol: benchmarkId,
			ok: false,
			insertedOrUpdated: 0,
			fromDate: today,
			toDate: today,
			error: `Benchmark não configurado para sincronização: ${benchmarkId}`
		};
	}

	const toDate = getTodayIsoDate();
	const fromDate = resolveSyncStartDate(db, config.benchmarkId, toDate, options?.fromDate);

	if (fromDate > toDate) {
		return {
			benchmarkId: config.benchmarkId,
			label: config.label,
			symbol: config.symbol,
			ok: true,
			insertedOrUpdated: 0,
			fromDate,
			toDate
		};
	}

	try {
		const rows = await fetchYahooDailySeries({ symbol: config.symbol, fromDate, toDate });
		const fetchedAt = new Date().toISOString();

		db.transaction((tx) => {
			for (const row of rows) {
				const closePrice = config.useAdjClose ? row.adjClose : row.close;
				tx.insert(benchmarkPrices)
					.values({
						benchmarkId: config.benchmarkId,
						date: row.date,
						closePrice,
						source: 'YAHOO',
						fetchedAt
					})
					.onConflictDoUpdate({
						target: [benchmarkPrices.benchmarkId, benchmarkPrices.date],
						set: {
							closePrice,
							source: 'YAHOO',
							fetchedAt
						}
					})
					.run();
			}
		});

		return {
			benchmarkId: config.benchmarkId,
			label: config.label,
			symbol: config.symbol,
			ok: true,
			insertedOrUpdated: rows.length,
			fromDate,
			toDate
		};
	} catch (err) {
		return {
			benchmarkId: config.benchmarkId,
			label: config.label,
			symbol: config.symbol,
			ok: false,
			insertedOrUpdated: 0,
			fromDate,
			toDate,
			error: err instanceof Error ? err.message : 'Erro desconhecido ao consultar Yahoo Finance'
		};
	}
}

/**
 * Return local SQLite cache summary for every benchmark configured in `YAHOO_BENCHMARKS`.
 */
export function getYahooBenchmarkSyncStatus(db: CrivoDb): YahooBenchmarkSyncStatus[] {
	return YAHOO_BENCHMARKS.map((config) => {
		const agg = db
			.select({
				count: sql<number>`count(*)`,
				earliestDate: sql<string | null>`min(${benchmarkPrices.date})`,
				latestDate: sql<string | null>`max(${benchmarkPrices.date})`,
				lastFetchedAt: sql<string | null>`max(${benchmarkPrices.fetchedAt})`
			})
			.from(benchmarkPrices)
			.where(eq(benchmarkPrices.benchmarkId, config.benchmarkId))
			.get();

		return {
			benchmarkId: config.benchmarkId,
			label: config.label,
			symbol: config.symbol,
			count: agg?.count ?? 0,
			earliestDate: agg?.earliestDate ?? null,
			latestDate: agg?.latestDate ?? null,
			lastFetchedAt: agg?.lastFetchedAt ?? null
		};
	});
}

/**
 * Determine the inclusive ISO start date for syncing `benchmarkId`.
 * Uses a 3-day overlap on incremental syncs or covers full portfolio history on first sync.
 */
function resolveSyncStartDate(
	db: CrivoDb,
	benchmarkId: MarketBenchmarkId,
	toDate: string,
	explicitFrom?: string
): string {
	if (explicitFrom) return explicitFrom;

	const latestCached = db
		.select({ date: benchmarkPrices.date })
		.from(benchmarkPrices)
		.where(eq(benchmarkPrices.benchmarkId, benchmarkId))
		.orderBy(desc(benchmarkPrices.date))
		.limit(1)
		.get();

	if (latestCached) {
		return addCalendarDays(latestCached.date, -DELTA_OVERLAP_DAYS);
	}

	const { year, month, day } = parseIsoDate(toDate);
	const defaultStart = utcDateToIso(
		new Date(Date.UTC(year - DEFAULT_LOOKBACK_YEARS, month - 1, day))
	);

	const earliestTx = db
		.select({ date: transactions.date })
		.from(transactions)
		.orderBy(asc(transactions.date))
		.limit(1)
		.get();

	if (earliestTx) {
		const bufferedTxStart = addCalendarDays(earliestTx.date, -7);
		return bufferedTxStart < defaultStart ? bufferedTxStart : defaultStart;
	}

	return defaultStart;
}
