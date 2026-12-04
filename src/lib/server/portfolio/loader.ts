/**
 * Shared server-side portfolio data loader and row/valuation mappers.
 *
 * Centralizes flat SQLite loading, single-asset relation queries, valuation merging,
 * and DTO mapping shared across portfolio listing, detail, comparison, and evaluation.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { FixedIncomeTermsInput } from '#lib/finance/assets/fixed-income/curve';
import type { AssetHistoryInput } from '#lib/finance/assets/types';
import type { AssetClass, Indexer, TransactionType } from '#lib/finance/interfaces';
import { resolveAnniversaryConfig } from '#lib/finance/labels';
import type { MarketValuationSnapshot } from '#lib/finance/valuation';
import type { UserDb } from '#lib/server/db';
import {
	assets,
	brokers,
	cachedOnlineValuations,
	fixedIncomeTerms,
	manualValuations,
	transactions
} from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';

export interface TransactionRow {
	id: number;
	assetId: number;
	assetName?: string;
	assetClass?: AssetClass;
	indexer?: Indexer | null;
	type: TransactionType;
	date: IsoDate;
	quantity: Decimal | null;
	unitPrice: Decimal | null;
	grossAmount: Decimal;
	taxAmount: Decimal;
	feeAmount: Decimal;
	contractedRate: Decimal | null;
	splitRatio: Decimal | null;
	notes: string | null;
}

export interface ValuationRow {
	id: number;
	date: IsoDate;
	unitPrice: Decimal;
	notes: string | null;
}

export interface LoadedAsset {
	asset: typeof assets.$inferSelect;
	terms: typeof fixedIncomeTerms.$inferSelect | null;
	brokerName: string | null;
	transactions: Array<typeof transactions.$inferSelect>;
	valuations: Array<typeof manualValuations.$inferSelect>;
	onlineValuations: MarketValuationSnapshot[];
}

/**
 * Load all portfolio assets, terms, brokers, transactions, manual valuations,
 * and cached online quotes for the current user in flat batch queries.
 */
export function loadPortfolioAssets(ctx: UserDb): LoadedAsset[] {
	const rows = ctx.db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.userId, ctx.userId))
		.orderBy(asc(assets.name))
		.all();

	if (rows.length === 0) return [];

	const assetIds = rows.map((row) => row.asset.id);
	const brokerRows = ctx.db.select().from(brokers).where(eq(brokers.userId, ctx.userId)).all();
	const brokerNameById = new Map(brokerRows.map((b) => [b.id, b.name]));
	const txsByAsset = groupByAssetId(
		ctx.db.select().from(transactions).where(inArray(transactions.assetId, assetIds)).all()
	);
	const valsByAsset = groupByAssetId(
		ctx.db.select().from(manualValuations).where(inArray(manualValuations.assetId, assetIds)).all()
	);

	const onlineSymbols = [
		...new Set(
			rows
				.filter((r) => r.asset.onlineSyncEnabled && r.asset.ticker?.trim())
				.map((r) => r.asset.ticker!.trim())
		)
	];
	const onlineBySymbol = new Map<string, MarketValuationSnapshot[]>();
	if (onlineSymbols.length > 0) {
		const onlineRows = ctx.db
			.select({
				symbol: cachedOnlineValuations.symbol,
				date: cachedOnlineValuations.date,
				closePrice: cachedOnlineValuations.closePrice
			})
			.from(cachedOnlineValuations)
			.where(inArray(cachedOnlineValuations.symbol, onlineSymbols))
			.orderBy(asc(cachedOnlineValuations.date))
			.all();
		for (const row of onlineRows) {
			const list = onlineBySymbol.get(row.symbol);
			const snap: MarketValuationSnapshot = { date: row.date, unitPrice: row.closePrice };
			if (list) list.push(snap);
			else onlineBySymbol.set(row.symbol, [snap]);
		}
	}

	return rows.map(({ asset, terms }) => {
		const symbol = asset.onlineSyncEnabled ? asset.ticker?.trim() : undefined;
		return {
			asset,
			terms,
			brokerName: asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null,
			transactions: txsByAsset.get(asset.id) ?? [],
			valuations: valsByAsset.get(asset.id) ?? [],
			onlineValuations: symbol ? (onlineBySymbol.get(symbol) ?? []) : []
		};
	});
}

/**
 * Select valuation snapshots for an asset, preferring online quotes by date when opted in.
 */
export function selectAssetValuations(loaded: LoadedAsset): MarketValuationSnapshot[] {
	return mergeAssetValuations(
		loaded.valuations,
		loaded.onlineValuations,
		loaded.asset.onlineSyncEnabled
	);
}

/**
 * Resolve pure fixed-income terms (including IPCA anniversary configuration) for a loaded asset.
 */
export function resolveLoadedFixedIncomeTerms(loaded: LoadedAsset): FixedIncomeTermsInput | null {
	const { asset, terms } = loaded;
	if (asset.assetClass !== 'RENDA_FIXA' || !terms) return null;

	const ann = resolveAnniversaryConfig({
		rfType: asset.rfType,
		indexer: terms.indexer,
		anniversaryDayOverride: terms.anniversaryDay,
		issueDate: terms.issueDate
	});
	return {
		indexer: terms.indexer,
		rate: terms.rate,
		indexLagMonths: terms.indexLagMonths,
		anniversaryDay: ann.anniversaryDay,
		useLotDateAnniversary: ann.useLotDateAnniversary
	};
}

/**
 * Map a loaded single asset into the pure `AssetHistoryInput` structure.
 */
export function toAssetHistoryInput(loaded: LoadedAsset): AssetHistoryInput {
	const { asset, transactions: assetTxs } = loaded;
	return {
		assetId: asset.id,
		assetClass: asset.assetClass,
		taxRegime: asset.taxRegime,
		terms: resolveLoadedFixedIncomeTerms(loaded),
		transactions: assetTxs,
		marketValuations: selectAssetValuations(loaded)
	};
}

/**
 * Merge manual valuations and cached online quotes, preferring online quotes per date
 * when `onlineSyncEnabled` is true and retaining manual rows as fallback.
 */
export function mergeAssetValuations(
	manualRows: ReadonlyArray<typeof manualValuations.$inferSelect>,
	onlineRows: readonly MarketValuationSnapshot[],
	onlineSyncEnabled: boolean
): MarketValuationSnapshot[] {
	const orderedManual = [...manualRows]
		.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
		.map((row) => ({ date: row.date, unitPrice: row.unitPrice }));
	if (!onlineSyncEnabled || onlineRows.length === 0) return orderedManual;

	const byDate = new Map<IsoDate, MarketValuationSnapshot>();
	for (const row of orderedManual) {
		byDate.set(row.date, row);
	}
	for (const row of onlineRows) {
		byDate.set(row.date, row);
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

interface AssetRelations {
	brokerName: string | null;
	transactions: Array<typeof transactions.$inferSelect>;
	valuations: Array<typeof manualValuations.$inferSelect>;
	onlineValuations: MarketValuationSnapshot[];
}

/**
 * Load an asset's broker name, transactions, manual valuations (newest-first),
 * and optional cached online valuations for single-asset detail views.
 */
export function loadAssetRelations(
	ctx: UserDb,
	assetId: number,
	brokerId: number | null,
	onlineSymbol?: string | null
): AssetRelations {
	const brokerRow = brokerId
		? ctx.db
				.select({ name: brokers.name })
				.from(brokers)
				.where(and(eq(brokers.id, brokerId), eq(brokers.userId, ctx.userId)))
				.get()
		: null;

	const assetTxs = ctx.db
		.select()
		.from(transactions)
		.where(eq(transactions.assetId, assetId))
		.orderBy(desc(transactions.date), desc(transactions.id))
		.all();

	const assetVals = ctx.db
		.select()
		.from(manualValuations)
		.where(eq(manualValuations.assetId, assetId))
		.orderBy(desc(manualValuations.date), desc(manualValuations.id))
		.all();

	const onlineValuations = onlineSymbol
		? ctx.db
				.select({
					date: cachedOnlineValuations.date,
					unitPrice: cachedOnlineValuations.closePrice
				})
				.from(cachedOnlineValuations)
				.where(eq(cachedOnlineValuations.symbol, onlineSymbol))
				.orderBy(asc(cachedOnlineValuations.date))
				.all()
		: [];

	return {
		brokerName: brokerRow?.name ?? null,
		transactions: assetTxs,
		valuations: assetVals,
		onlineValuations
	};
}

/**
 * Map a raw SQLite transaction row into a plain serializable TransactionRow.
 */
export function toTransactionRow(
	tx: typeof transactions.$inferSelect,
	meta?: { assetName?: string; assetClass?: AssetClass; indexer?: Indexer | null }
): TransactionRow {
	return {
		id: tx.id,
		assetId: tx.assetId,
		...(meta?.assetName !== undefined ? { assetName: meta.assetName } : {}),
		...(meta?.assetClass !== undefined ? { assetClass: meta.assetClass } : {}),
		...(meta?.indexer !== undefined ? { indexer: meta.indexer } : {}),
		type: tx.type,
		date: tx.date,
		quantity: tx.quantity,
		unitPrice: tx.unitPrice,
		grossAmount: tx.grossAmount,
		taxAmount: tx.taxAmount,
		feeAmount: tx.feeAmount,
		contractedRate: tx.contractedRate,
		splitRatio: tx.splitRatio,
		notes: tx.notes
	};
}

/**
 * Map a raw SQLite manual valuation row into a plain serializable ValuationRow.
 */
export function toValuationRow(val: typeof manualValuations.$inferSelect): ValuationRow {
	return {
		id: val.id,
		date: val.date,
		unitPrice: val.unitPrice,
		notes: val.notes
	};
}

/**
 * Group rows by `assetId` for O(1) lookup.
 */
function groupByAssetId<T extends { assetId: number }>(rows: readonly T[]): Map<number, T[]> {
	const map = new Map<number, T[]>();
	for (const row of rows) {
		const list = map.get(row.assetId);
		if (list) list.push(row);
		else map.set(row.assetId, [row]);
	}
	return map;
}
