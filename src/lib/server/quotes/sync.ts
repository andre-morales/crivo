/**
 * Unified online quote synchronization service for market benchmarks and
 * opted-in variable-income assets, backed by `cached_online_valuations`.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { CrivoDb, UserDb } from '#lib/server/db';
import {
	assets,
	cachedOnlineValuations,
	type MarketBenchmarkId,
	transactions
} from '#lib/server/db/schema';
import { fetchYahooDailySeries } from '#lib/server/yahoo/client';
import { addCalendarDays, getTodayIsoDate, type IsoDate } from '#lib/utils/date';

const LOOKBACK_BUFFER_DAYS = 7;
const DELTA_OVERLAP_DAYS = 3;
const SUPPORTED_ASSET_CLASSES = new Set(['FII', 'ETF', 'ACAO']);

export interface MarketBenchmarkConfig {
	benchmarkId: MarketBenchmarkId;
	label: string;
	symbol: string;
	useAdjClose: boolean;
}

export const MARKET_BENCHMARKS: readonly MarketBenchmarkConfig[] = [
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

export interface SymbolSyncResult {
	symbol: string;
	isBenchmark: boolean;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: IsoDate;
	toDate: IsoDate;
	error?: string;
}

export interface SymbolSyncStatus {
	symbol: string;
	isBenchmark: boolean;
	count: number;
	earliestDate: IsoDate | null;
	latestDate: IsoDate | null;
	lastFetchedAt: string | null;
}

/**
 * Sync all market benchmark symbols and distinct online-enabled asset symbols
 * owned by the current user, deduplicated by symbol.
 */
export async function syncAllMarketSymbols(
	ctx: UserDb,
	options?: { fromDate?: IsoDate }
): Promise<SymbolSyncResult[]> {
	const targets = listSyncTargets(ctx);
	const results: SymbolSyncResult[] = [];
	for (const target of targets) {
		results.push(
			await syncSymbolQuotes(ctx.db, target.symbol, {
				fromDate: options?.fromDate,
				isBenchmark: target.isBenchmark,
				earliestTxDate: target.earliestTxDate
			})
		);
	}
	return results;
}

/**
 * Fetch and cache daily close and adjusted-close prices for a single symbol
 * into `cached_online_valuations`.
 */
export async function syncSymbolQuotes(
	db: CrivoDb,
	symbol: string,
	options?: { fromDate?: IsoDate; isBenchmark?: boolean; earliestTxDate?: IsoDate | null }
): Promise<SymbolSyncResult> {
	const today = getTodayIsoDate();
	const isBenchmark = options?.isBenchmark ?? false;
	const { fromDate, hasCached } = resolveSyncStartDate(
		db,
		symbol,
		today,
		options?.fromDate,
		options?.earliestTxDate
	);
	const base = { symbol, isBenchmark, fromDate, toDate: today, insertedOrUpdated: 0 };
	if (fromDate > today) return { ...base, ok: true };

	try {
		const prices = await fetchYahooDailySeries({ symbol, fromDate, toDate: today });
		if (prices.length === 0) {
			if (hasCached) return { ...base, ok: true };
			return {
				...base,
				ok: false,
				error: 'O provedor não retornou cotações diárias para este período.'
			};
		}
		const fetchedAt = new Date().toISOString();
		db.transaction((tx) => {
			for (const price of prices) {
				tx.insert(cachedOnlineValuations)
					.values({
						symbol,
						date: price.date,
						closePrice: price.close,
						adjClosePrice: price.adjClose,
						source: 'YAHOO',
						fetchedAt
					})
					.onConflictDoUpdate({
						target: [cachedOnlineValuations.symbol, cachedOnlineValuations.date],
						set: {
							closePrice: price.close,
							adjClosePrice: price.adjClose,
							source: 'YAHOO',
							fetchedAt
						}
					})
					.run();
			}
		});
		return { ...base, ok: true, insertedOrUpdated: prices.length };
	} catch (err) {
		return {
			...base,
			ok: false,
			error:
				err instanceof Error
					? err.message
					: 'Erro desconhecido ao consultar o provedor de cotações.'
		};
	}
}

/**
 * Validate and sync daily online quotes for one opted-in asset owned by the current user.
 */
export async function syncAssetOnlineQuotes(
	ctx: UserDb,
	assetId: number,
	options?: { fromDate?: IsoDate }
): Promise<SymbolSyncResult> {
	const today = getTodayIsoDate();
	const asset = ctx.db
		.select()
		.from(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
		.get();
	if (!asset) return failure('', today, today, 'Ativo não encontrado.');
	if (!SUPPORTED_ASSET_CLASSES.has(asset.assetClass)) {
		return failure(
			asset.ticker?.trim() ?? '',
			today,
			today,
			'Cotação online disponível apenas para FIIs, ações e ETFs.'
		);
	}
	if (!asset.onlineSyncEnabled) {
		return failure(
			asset.ticker?.trim() ?? '',
			today,
			today,
			'Ative a cotação online para este ativo.'
		);
	}
	const symbol = asset.ticker?.trim() ?? '';
	if (!symbol) {
		return failure('', today, today, 'Informe o ticker do ativo para sincronizar cotações online.');
	}

	const earliestTx = ctx.db
		.select({ date: transactions.date })
		.from(transactions)
		.where(eq(transactions.assetId, assetId))
		.orderBy(asc(transactions.date))
		.limit(1)
		.get();

	return syncSymbolQuotes(ctx.db, symbol, {
		fromDate: options?.fromDate,
		isBenchmark: MARKET_BENCHMARKS.some((b) => b.symbol === symbol),
		earliestTxDate: earliestTx?.date ?? null
	});
}

/**
 * Return local SQLite cache summary for every benchmark and distinct online-enabled
 * asset symbol, deduplicated with benchmarks listed first.
 */
export function getMarketSyncStatuses(ctx: UserDb): SymbolSyncStatus[] {
	return listSyncTargets(ctx).map((target) => ({
		symbol: target.symbol,
		isBenchmark: target.isBenchmark,
		...querySymbolStatus(ctx.db, target.symbol)
	}));
}

/**
 * Read cached online quote coverage for one asset owned by the current user.
 */
export function getAssetOnlineSyncStatus(
	ctx: UserDb,
	assetId: number
): Omit<SymbolSyncStatus, 'symbol' | 'isBenchmark'> {
	const asset = ctx.db
		.select({ ticker: assets.ticker })
		.from(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
		.get();
	const symbol = asset?.ticker?.trim();
	if (!symbol) {
		return { count: 0, earliestDate: null, latestDate: null, lastFetchedAt: null };
	}
	return querySymbolStatus(ctx.db, symbol);
}

/**
 * Enable or disable online quote sync for an eligible asset owned by the current user.
 */
export function setAssetOnlineSyncEnabled(ctx: UserDb, assetId: number, enabled: boolean): boolean {
	const updated = ctx.db
		.update(assets)
		.set({ onlineSyncEnabled: enabled })
		.where(
			and(
				eq(assets.id, assetId),
				eq(assets.userId, ctx.userId),
				sql`${assets.assetClass} in ('FII', 'ETF', 'ACAO')`
			)
		)
		.returning({ id: assets.id })
		.get();
	return Boolean(updated);
}

interface SyncTarget {
	symbol: string;
	isBenchmark: boolean;
	earliestTxDate: IsoDate | null;
}

/**
 * Build the deduplicated list of benchmark symbols (first) and distinct enabled asset tickers.
 */
function listSyncTargets(ctx: UserDb): SyncTarget[] {
	const targets: SyncTarget[] = [];
	const seen = new Set<string>();

	const globalEarliestTx = ctx.db
		.select({ date: transactions.date })
		.from(transactions)
		.orderBy(asc(transactions.date))
		.limit(1)
		.get();

	for (const b of MARKET_BENCHMARKS) {
		seen.add(b.symbol);
		targets.push({
			symbol: b.symbol,
			isBenchmark: true,
			earliestTxDate: globalEarliestTx?.date ?? null
		});
	}

	const enabledAssets = ctx.db
		.select({ id: assets.id, ticker: assets.ticker })
		.from(assets)
		.where(and(eq(assets.userId, ctx.userId), eq(assets.onlineSyncEnabled, true)))
		.orderBy(asc(assets.ticker))
		.all();

	const assetIdsBySymbol = new Map<string, number[]>();
	for (const asset of enabledAssets) {
		const sym = asset.ticker?.trim();
		if (sym && !seen.has(sym)) {
			const list = assetIdsBySymbol.get(sym);
			if (list) list.push(asset.id);
			else assetIdsBySymbol.set(sym, [asset.id]);
		}
	}

	for (const sym of [...assetIdsBySymbol.keys()].sort((a, b) => a.localeCompare(b))) {
		const ids = assetIdsBySymbol.get(sym) ?? [];
		const earliestAssetTx =
			ids.length > 0
				? ctx.db
						.select({ date: transactions.date })
						.from(transactions)
						.where(inArray(transactions.assetId, ids))
						.orderBy(asc(transactions.date))
						.limit(1)
						.get()
				: null;
		targets.push({
			symbol: sym,
			isBenchmark: false,
			earliestTxDate: earliestAssetTx?.date ?? null
		});
	}

	return targets;
}

/**
 * Query aggregate count, date coverage, and last fetch timestamp for a symbol.
 */
function querySymbolStatus(
	db: CrivoDb,
	symbol: string
): Omit<SymbolSyncStatus, 'symbol' | 'isBenchmark'> {
	const agg = db
		.select({
			count: sql<number>`count(*)`,
			earliestDate: sql<IsoDate | null>`min(${cachedOnlineValuations.date})`,
			latestDate: sql<IsoDate | null>`max(${cachedOnlineValuations.date})`,
			lastFetchedAt: sql<string | null>`max(${cachedOnlineValuations.fetchedAt})`
		})
		.from(cachedOnlineValuations)
		.where(eq(cachedOnlineValuations.symbol, symbol))
		.get();

	return {
		count: agg?.count ?? 0,
		earliestDate: agg?.earliestDate ?? null,
		latestDate: agg?.latestDate ?? null,
		lastFetchedAt: agg?.lastFetchedAt ?? null
	};
}

/**
 * Determine the inclusive ISO start date for syncing `symbol`.
 * Uses 7 days before `earliestTxDate` (or `toDate` when no transactions exist),
 * automatically backfilling if an older transaction is added, or a 3-day overlap
 * on incremental delta syncs.
 */
function resolveSyncStartDate(
	db: CrivoDb,
	symbol: string,
	toDate: IsoDate,
	explicitFrom?: IsoDate,
	earliestTxDate?: IsoDate | null
): { fromDate: IsoDate; hasCached: boolean } {
	const agg = db
		.select({
			earliestDate: sql<IsoDate | null>`min(${cachedOnlineValuations.date})`,
			latestDate: sql<IsoDate | null>`max(${cachedOnlineValuations.date})`
		})
		.from(cachedOnlineValuations)
		.where(eq(cachedOnlineValuations.symbol, symbol))
		.get();

	const hasCached = Boolean(agg?.latestDate);
	if (explicitFrom) {
		return { fromDate: explicitFrom, hasCached };
	}

	const neededStart = addCalendarDays(earliestTxDate ?? toDate, -LOOKBACK_BUFFER_DAYS);
	if (agg?.latestDate && agg.earliestDate) {
		if (earliestTxDate && neededStart < agg.earliestDate) {
			return { fromDate: neededStart, hasCached: true };
		}
		return {
			fromDate: addCalendarDays(agg.latestDate, -DELTA_OVERLAP_DAYS),
			hasCached: true
		};
	}

	return { fromDate: neededStart, hasCached: false };
}

/**
 * Build a sync failure result for validation errors.
 */
function failure(
	symbol: string,
	fromDate: IsoDate,
	toDate: IsoDate,
	error: string
): SymbolSyncResult {
	return { symbol, isBenchmark: false, ok: false, insertedOrUpdated: 0, fromDate, toDate, error };
}
