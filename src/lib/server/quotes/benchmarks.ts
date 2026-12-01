/**
 * Server-side market benchmark synchronization and SQLite cache status service.
 */
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { CrivoDb } from '#lib/server/db';
import { benchmarkPrices, type MarketBenchmarkId, transactions } from '#lib/server/db/schema';
import { fetchYahooDailySeries } from '#lib/server/yahoo/client';
import {
	addCalendarDays,
	getTodayIsoDate,
	type IsoDate,
	parseIsoDate,
	utcDateToIso
} from '#lib/utils/date';

const DEFAULT_LOOKBACK_YEARS = 3;
const DELTA_OVERLAP_DAYS = 3;

interface MarketBenchmarkConfig {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	useAdjClose: boolean;
}

const MARKET_BENCHMARKS: readonly MarketBenchmarkConfig[] = [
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

export interface MarketBenchmarkSyncResult {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: IsoDate;
	toDate: IsoDate;
	error?: string;
}

export interface MarketBenchmarkSyncStatus {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	count: number;
	earliestDate: IsoDate | null;
	latestDate: IsoDate | null;
	lastFetchedAt: string | null;
}

/**
 * Sync all active market benchmarks configured in `MARKET_BENCHMARKS`.
 */
export async function syncAllMarketBenchmarks(
	db: CrivoDb,
	options?: { fromDate?: IsoDate }
): Promise<MarketBenchmarkSyncResult[]> {
	const results: MarketBenchmarkSyncResult[] = [];
	for (const config of MARKET_BENCHMARKS) {
		results.push(await syncMarketBenchmark(db, config.benchmarkId, options));
	}
	return results;
}

/**
 * Sync a single market benchmark into SQLite `benchmark_prices`.
 * Gracefully catches network/API errors and returns `ok: false` without throwing.
 */
export async function syncMarketBenchmark(
	db: CrivoDb,
	benchmarkId: MarketBenchmarkId,
	options?: { fromDate?: IsoDate }
): Promise<MarketBenchmarkSyncResult> {
	const today = getTodayIsoDate();
	const config = MARKET_BENCHMARKS.find((item) => item.benchmarkId === benchmarkId);
	if (!config) {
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

	const toDate = today;
	const fromDate = resolveSyncStartDate(db, benchmarkId, toDate, options?.fromDate);
	const baseResponse = {
		benchmarkId,
		label: config.label,
		symbol: config.symbol,
		fromDate,
		toDate,
		insertedOrUpdated: 0
	};

	if (fromDate > toDate) {
		return { ...baseResponse, ok: true };
	}

	try {
		const rows = await fetchYahooDailySeries({ symbol: config.symbol, fromDate, toDate });
		const fetchedAt = new Date().toISOString();

		db.transaction((tx) => {
			for (const row of rows) {
				const closePrice = config.useAdjClose ? row.adjClose : row.close;
				tx.insert(benchmarkPrices)
					.values({
						benchmarkId,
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

		return { ...baseResponse, ok: true, insertedOrUpdated: rows.length };
	} catch (err) {
		const errMsg =
			err instanceof Error ? err.message : 'Erro desconhecido ao consultar o provedor de cotações';
		return { ...baseResponse, ok: false, error: errMsg };
	}
}

/**
 * Return local SQLite cache summary for every benchmark configured in `MARKET_BENCHMARKS`.
 */
export function getMarketBenchmarkSyncStatus(db: CrivoDb): MarketBenchmarkSyncStatus[] {
	return MARKET_BENCHMARKS.map((config) => {
		const agg = db
			.select({
				count: sql<number>`count(*)`,
				earliestDate: sql<IsoDate | null>`min(${benchmarkPrices.date})`,
				latestDate: sql<IsoDate | null>`max(${benchmarkPrices.date})`,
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
	toDate: IsoDate,
	explicitFrom?: IsoDate
): IsoDate {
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
