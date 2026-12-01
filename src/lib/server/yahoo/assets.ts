/**
 * Yahoo Finance synchronization service for user-owned stock and ETF assets.
 */
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { UserDb } from '#lib/server/db';
import { assets, marketValuations, transactions } from '#lib/server/db/schema';
import {
	addCalendarDays,
	getTodayIsoDate,
	type IsoDate,
	parseIsoDate,
	utcDateToIso
} from '#lib/utils/date';
import { fetchYahooDailySeries } from './client';

const INITIAL_LOOKBACK_YEARS = 3;
const DELTA_OVERLAP_DAYS = 3;
const SUPPORTED_ASSET_CLASSES = new Set(['FII', 'ETF', 'ACAO']);

export interface YahooAssetSyncResult {
	assetId: number;
	symbol: string | null;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: IsoDate;
	toDate: IsoDate;
	error?: string;
}

export interface YahooAssetSyncStatus {
	count: number;
	latestDate: IsoDate | null;
	lastSyncedAt: string | null;
}

export interface YahooEnabledAssetStatus extends YahooAssetSyncStatus {
	assetId: number;
	name: string;
	symbol: string | null;
}

/**
 * Read cached Yahoo price coverage for one asset owned by the current user.
 */
export function getYahooAssetSyncStatus(ctx: UserDb, assetId: number): YahooAssetSyncStatus {
	const status = ctx.db
		.select({
			count: sql<number>`count(*)`,
			latestDate: sql<IsoDate | null>`max(${marketValuations.date})`,
			lastSyncedAt: sql<string | null>`max(${marketValuations.createdAt})`
		})
		.from(marketValuations)
		.innerJoin(assets, eq(marketValuations.assetId, assets.id))
		.where(
			and(
				eq(marketValuations.assetId, assetId),
				eq(marketValuations.source, 'YAHOO'),
				eq(assets.userId, ctx.userId)
			)
		)
		.get();
	return {
		count: status?.count ?? 0,
		latestDate: status?.latestDate ?? null,
		lastSyncedAt: status?.lastSyncedAt ?? null
	};
}

/**
 * Enable or disable Yahoo sync for an eligible asset owned by the current user.
 */
export function setYahooAssetSyncEnabled(ctx: UserDb, assetId: number, enabled: boolean): boolean {
	const updated = ctx.db
		.update(assets)
		.set({ yahooSyncEnabled: enabled })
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

/**
 * Sync all Yahoo-enabled stock and ETF assets owned by the current user.
 */
export async function syncAllEnabledYahooAssets(ctx: UserDb): Promise<YahooAssetSyncResult[]> {
	const enabledAssets = ctx.db
		.select({ id: assets.id })
		.from(assets)
		.where(and(eq(assets.userId, ctx.userId), eq(assets.yahooSyncEnabled, true)))
		.orderBy(asc(assets.name))
		.all();
	const results: YahooAssetSyncResult[] = [];
	for (const asset of enabledAssets) {
		results.push(await syncYahooAssetPrices(ctx, asset.id));
	}
	return results;
}

/**
 * List enabled Yahoo symbols and cached price freshness for the current user.
 */
export function getEnabledYahooAssetStatuses(ctx: UserDb): YahooEnabledAssetStatus[] {
	const enabledAssets = ctx.db
		.select({ id: assets.id, name: assets.name, ticker: assets.ticker })
		.from(assets)
		.where(and(eq(assets.userId, ctx.userId), eq(assets.yahooSyncEnabled, true)))
		.orderBy(asc(assets.name))
		.all();
	return enabledAssets.map((asset) => ({
		assetId: asset.id,
		name: asset.name,
		symbol: asset.ticker,
		...getYahooAssetSyncStatus(ctx, asset.id)
	}));
}

/**
 * Fetch and cache daily Yahoo close prices for one opted-in asset.
 */
export async function syncYahooAssetPrices(
	ctx: UserDb,
	assetId: number,
	options?: { fromDate?: IsoDate }
): Promise<YahooAssetSyncResult> {
	const today = getTodayIsoDate();
	const asset = ctx.db
		.select()
		.from(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
		.get();
	if (!asset) return failure(assetId, null, today, today, 'Ativo não encontrado.');
	if (!SUPPORTED_ASSET_CLASSES.has(asset.assetClass)) {
		return failure(
			assetId,
			asset.ticker,
			today,
			today,
			'Yahoo sync disponível apenas para ações e ETFs.'
		);
	}
	if (!asset.yahooSyncEnabled) {
		return failure(
			assetId,
			asset.ticker,
			today,
			today,
			'Ative a sincronização Yahoo para este ativo.'
		);
	}
	if (!asset.ticker?.trim()) {
		return failure(
			assetId,
			null,
			today,
			today,
			'Informe o símbolo Yahoo no campo ticker do ativo.'
		);
	}

	const symbol = asset.ticker.trim();
	const fromDate = options?.fromDate ?? resolveSyncStartDate(ctx, assetId, today);
	const base = { assetId, symbol, fromDate, toDate: today, insertedOrUpdated: 0 };
	if (fromDate > today) return { ...base, ok: true };

	try {
		const prices = await fetchYahooDailySeries({ symbol, fromDate, toDate: today });
		if (prices.length === 0) {
			return { ...base, ok: false, error: 'Yahoo não retornou preços diários para este período.' };
		}
		const createdAt = new Date().toISOString();
		ctx.db.transaction((tx) => {
			for (const price of prices) {
				tx.insert(marketValuations)
					.values({
						assetId,
						date: price.date,
						unitPrice: price.close,
						source: 'YAHOO',
						notes: null,
						createdAt
					})
					.onConflictDoUpdate({
						target: [marketValuations.assetId, marketValuations.date],
						targetWhere: sql`${marketValuations.source} = 'YAHOO'`,
						set: { unitPrice: price.close, createdAt }
					})
					.run();
			}
		});
		return { ...base, ok: true, insertedOrUpdated: prices.length };
	} catch (err) {
		return {
			...base,
			ok: false,
			error: err instanceof Error ? err.message : 'Erro desconhecido ao consultar Yahoo Finance.'
		};
	}
}

/**
 * Build a sync failure result for validation and fetch errors.
 */
function failure(
	assetId: number,
	symbol: string | null,
	fromDate: IsoDate,
	toDate: IsoDate,
	error: string
): YahooAssetSyncResult {
	return { assetId, symbol, ok: false, insertedOrUpdated: 0, fromDate, toDate, error };
}

/**
 * Resume from the latest cached Yahoo close with an overlap, or seed from portfolio history.
 */
function resolveSyncStartDate(ctx: UserDb, assetId: number, toDate: IsoDate): IsoDate {
	const latestCached = ctx.db
		.select({ date: marketValuations.date })
		.from(marketValuations)
		.where(and(eq(marketValuations.assetId, assetId), eq(marketValuations.source, 'YAHOO')))
		.orderBy(desc(marketValuations.date))
		.limit(1)
		.get();
	if (latestCached) return addCalendarDays(latestCached.date, -DELTA_OVERLAP_DAYS);

	const { year, month, day } = parseIsoDate(toDate);
	const defaultStart = utcDateToIso(
		new Date(Date.UTC(year - INITIAL_LOOKBACK_YEARS, month - 1, day))
	);
	const earliestTransaction = ctx.db
		.select({ date: transactions.date })
		.from(transactions)
		.where(eq(transactions.assetId, assetId))
		.orderBy(asc(transactions.date))
		.limit(1)
		.get();
	if (!earliestTransaction) return defaultStart;
	const bufferedStart = addCalendarDays(earliestTransaction.date, -7);
	return bufferedStart < defaultStart ? bufferedStart : defaultStart;
}
