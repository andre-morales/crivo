/**
 * Online quote synchronization service for user-owned variable-income assets.
 */
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { UserDb } from '#lib/server/db';
import { assets, marketValuations, transactions } from '#lib/server/db/schema';
import { fetchYahooDailySeries } from '#lib/server/yahoo/client';
import {
	addCalendarDays,
	getTodayIsoDate,
	type IsoDate,
	parseIsoDate,
	utcDateToIso
} from '#lib/utils/date';

const INITIAL_LOOKBACK_YEARS = 3;
const DELTA_OVERLAP_DAYS = 3;
const SUPPORTED_ASSET_CLASSES = new Set(['FII', 'ETF', 'ACAO']);

export interface AssetQuoteSyncResult {
	assetId: number;
	symbol: string | null;
	ok: boolean;
	insertedOrUpdated: number;
	fromDate: IsoDate;
	toDate: IsoDate;
	error?: string;
}

export interface AssetQuoteSyncStatus {
	count: number;
	latestDate: IsoDate | null;
	lastSyncedAt: string | null;
}

export interface EnabledAssetQuoteStatus extends AssetQuoteSyncStatus {
	assetId: number;
	name: string;
	symbol: string | null;
}

/**
 * Read cached online quote coverage for one asset owned by the current user.
 */
export function getAssetQuoteSyncStatus(ctx: UserDb, assetId: number): AssetQuoteSyncStatus {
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
				ne(marketValuations.source, 'MANUAL'),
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

/**
 * Sync all online-enabled variable-income assets owned by the current user.
 */
export async function syncAllEnabledAssetQuotes(ctx: UserDb): Promise<AssetQuoteSyncResult[]> {
	const enabledAssets = ctx.db
		.select({ id: assets.id })
		.from(assets)
		.where(and(eq(assets.userId, ctx.userId), eq(assets.onlineSyncEnabled, true)))
		.orderBy(asc(assets.name))
		.all();
	const results: AssetQuoteSyncResult[] = [];
	for (const asset of enabledAssets) {
		results.push(await syncAssetQuotes(ctx, asset.id));
	}
	return results;
}

/**
 * List online-enabled asset symbols and cached quote freshness for the current user.
 */
export function getEnabledAssetQuoteStatuses(ctx: UserDb): EnabledAssetQuoteStatus[] {
	const enabledAssets = ctx.db
		.select({ id: assets.id, name: assets.name, ticker: assets.ticker })
		.from(assets)
		.where(and(eq(assets.userId, ctx.userId), eq(assets.onlineSyncEnabled, true)))
		.orderBy(asc(assets.name))
		.all();
	return enabledAssets.map((asset) => ({
		assetId: asset.id,
		name: asset.name,
		symbol: asset.ticker,
		...getAssetQuoteSyncStatus(ctx, asset.id)
	}));
}

/**
 * Fetch and cache daily close prices for one opted-in asset.
 */
export async function syncAssetQuotes(
	ctx: UserDb,
	assetId: number,
	options?: { fromDate?: IsoDate }
): Promise<AssetQuoteSyncResult> {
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
			'Cotação online disponível apenas para FIIs, ações e ETFs.'
		);
	}
	if (!asset.onlineSyncEnabled) {
		return failure(assetId, asset.ticker, today, today, 'Ative a cotação online para este ativo.');
	}
	if (!asset.ticker?.trim()) {
		return failure(
			assetId,
			null,
			today,
			today,
			'Informe o ticker do ativo para sincronizar cotações online.'
		);
	}

	const symbol = asset.ticker.trim();
	const fromDate = options?.fromDate ?? resolveSyncStartDate(ctx, assetId, today);
	const base = { assetId, symbol, fromDate, toDate: today, insertedOrUpdated: 0 };
	if (fromDate > today) return { ...base, ok: true };

	try {
		const prices = await fetchYahooDailySeries({ symbol, fromDate, toDate: today });
		if (prices.length === 0) {
			return {
				...base,
				ok: false,
				error: 'O provedor não retornou cotações diárias para este período.'
			};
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
			error:
				err instanceof Error
					? err.message
					: 'Erro desconhecido ao consultar o provedor de cotações.'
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
): AssetQuoteSyncResult {
	return { assetId, symbol, ok: false, insertedOrUpdated: 0, fromDate, toDate, error };
}

/**
 * Resume from the latest cached online close with an overlap, or seed from portfolio history.
 */
function resolveSyncStartDate(ctx: UserDb, assetId: number, toDate: IsoDate): IsoDate {
	const latestCached = ctx.db
		.select({ date: marketValuations.date })
		.from(marketValuations)
		.where(and(eq(marketValuations.assetId, assetId), ne(marketValuations.source, 'MANUAL')))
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
