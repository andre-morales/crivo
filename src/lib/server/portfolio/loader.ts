/**
 * Shared server-side portfolio data loader and per-asset evaluator.
 *
 * Centralizes flat SQLite loading, single-asset relation queries, row mapping,
 * and normalizing each asset's pure finance engine output into a uniform shape
 * shared by listing, detail, and dashboard routes.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { sum, ZERO } from '#lib/finance/decimal';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/fixed-income/position';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/funds/position';
import { resolveAnniversaryConfig } from '#lib/finance/labels';
import type { PerformanceAssetInput } from '#lib/finance/performance/types';
import type { MarketValuationSnapshot, PriceSource } from '#lib/finance/valuation';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/variable-income/position';
import type { UserDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	brokers,
	cachedOnlineValuations,
	fixedIncomeTerms,
	type Indexer,
	manualValuations,
	transactions,
	type TransactionType
} from '#lib/server/db/schema';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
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

export interface LoadedPortfolioAsset {
	asset: typeof assets.$inferSelect;
	terms: typeof fixedIncomeTerms.$inferSelect | null;
	brokerName: string | null;
	transactions: Array<typeof transactions.$inferSelect>;
	valuations: Array<typeof manualValuations.$inferSelect>;
	onlineValuations: MarketValuationSnapshot[];
}

interface PositionValuationMetrics {
	grossValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
}

interface PositionMetrics {
	isOpen: boolean;
	openQuantity: Decimal;
	totalInvested: Decimal;
	remainingCostBasis: Decimal;
	totalIncomeNet: Decimal;
	totalAmortizationsNet: Decimal;
	totalSalesNet: Decimal;
	totalCashReceivedNet: Decimal;
	curve: PositionValuationMetrics;
	market: PositionValuationMetrics | null;
	buyDate: IsoDate | null;
	holdingDays: number | null;
	isEstimated: boolean;
	priceSource: PriceSource | 'CURVE';
}

export interface CompletePositionMetrics extends PositionMetrics {
	portfolioShare: Decimal | null;
}

export interface AssetEvaluationError {
	assetId: number;
	assetName: string;
	error: string;
}

export interface EvaluatedAssetOk {
	loaded: LoadedPortfolioAsset;
	metrics: CompletePositionMetrics;
}

export type EvaluatedAssetResult =
	| ({ ok: true } & EvaluatedAssetOk)
	| {
			ok: false;
			loaded: LoadedPortfolioAsset;
			error: string;
	  };

/**
 * Load all portfolio assets, transactions, valuations, brokers, and BCB market data
 * for the current user in flat queries and evaluate each asset as of `asOfDate`.
 */
export function evaluatePortfolioAssets(
	ctx: UserDb,
	asOfDate: IsoDate,
	marketProvider?: MarketDataProvider
): EvaluatedAssetResult[] {
	// Fetch ALL of the user's assets
	const rows = ctx.db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.userId, ctx.userId))
		.orderBy(asc(assets.name))
		.all();

	if (rows.length === 0) return [];

	// Enrich the assets with all their transactions and valuations ever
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

	const provider = marketProvider ?? new MarketDataProvider(ctx);
	const rawResults = rows.map(({ asset, terms }) => {
		const symbol = asset.onlineSyncEnabled ? asset.ticker?.trim() : undefined;
		const loaded: LoadedPortfolioAsset = {
			asset,
			terms,
			brokerName: asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null,
			transactions: txsByAsset.get(asset.id) ?? [],
			valuations: valsByAsset.get(asset.id) ?? [],
			onlineValuations: symbol ? (onlineBySymbol.get(symbol) ?? []) : []
		};

		try {
			return {
				ok: true as const,
				loaded,
				metrics: evaluateSingleAsset(loaded, asOfDate, provider)
			};
		} catch (err) {
			return {
				ok: false as const,
				loaded,
				error: err instanceof Error ? err.message : 'Erro ao avaliar posição.'
			};
		}
	});

	const totalOpenGross = sum(
		rawResults.flatMap((res) =>
			res.ok && res.metrics.isOpen ? [res.metrics.curve.grossValue] : []
		)
	);

	return rawResults.map((res) => {
		if (!res.ok) return res;
		const portfolioShare =
			res.metrics.isOpen && totalOpenGross.gt(ZERO)
				? res.metrics.curve.grossValue.div(totalOpenGross)
				: null;
		return {
			ok: true,
			loaded: res.loaded,
			metrics: { ...res.metrics, portfolioShare }
		};
	});
}

/**
 * Split evaluated portfolio results into valid evaluations and asset-level evaluation errors.
 */
export function partitionEvaluatedAssets(results: readonly EvaluatedAssetResult[]): {
	evaluated: EvaluatedAssetOk[];
	evaluationErrors: AssetEvaluationError[];
} {
	const evaluated: EvaluatedAssetOk[] = [];
	const evaluationErrors: AssetEvaluationError[] = [];

	for (const result of results) {
		if (!result.ok) {
			evaluationErrors.push({
				assetId: result.loaded.asset.id,
				assetName: result.loaded.asset.name,
				error: result.error
			});
		} else {
			evaluated.push({ loaded: result.loaded, metrics: result.metrics });
		}
	}

	return { evaluated, evaluationErrors };
}

/**
 * Select valuation snapshots for an asset, preferring online quotes by date when opted in.
 */
export function selectAssetValuations(loaded: LoadedPortfolioAsset): MarketValuationSnapshot[] {
	return mergeAssetValuations(
		loaded.valuations,
		loaded.onlineValuations,
		loaded.asset.onlineSyncEnabled
	);
}

/**
 * Map a loaded portfolio asset into the pure `PerformanceAssetInput` structure.
 */
export function toPerformanceAssetInput(loaded: LoadedPortfolioAsset): PerformanceAssetInput {
	const { asset, terms, transactions: assetTxs } = loaded;
	const valuations = selectAssetValuations(loaded);
	const resolvedTerms =
		asset.assetClass === 'RENDA_FIXA' && terms
			? (() => {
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
				})()
			: null;

	return {
		assetId: asset.id,
		assetClass: asset.assetClass,
		taxRegime: asset.taxRegime,
		terms: resolvedTerms,
		transactions: assetTxs,
		marketValuations: valuations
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
 * Dispatch a loaded portfolio asset to its pure finance engine and normalize the result.
 */
function evaluateSingleAsset(
	loaded: LoadedPortfolioAsset,
	asOfDate: IsoDate,
	marketProvider: MarketDataProvider
): PositionMetrics {
	const { asset, terms, transactions: assetTxs } = loaded;
	const selectedValuations = selectAssetValuations(loaded);

	if (asset.assetClass === 'RENDA_FIXA' && terms) {
		const annConfig = resolveAnniversaryConfig({
			rfType: asset.rfType,
			indexer: terms.indexer,
			anniversaryDayOverride: terms.anniversaryDay,
			issueDate: terms.issueDate
		});
		const pos = evaluateFixedIncomePosition({
			terms: {
				...terms,
				anniversaryDay: annConfig.anniversaryDay,
				useLotDateAnniversary: annConfig.useLotDateAnniversary
			},
			taxRegime: asset.taxRegime,
			transactions: assetTxs,
			marketValuations: selectedValuations,
			asOfDate,
			marketData: marketProvider.getBcbRates()
		});
		return normalizeRfPosition(pos);
	}

	const pos =
		asset.assetClass === 'FUNDO'
			? evaluateFundPosition({
					taxRegime: asset.taxRegime,
					transactions: assetTxs,
					marketValuations: selectedValuations,
					asOfDate
				})
			: evaluateVariableIncomePosition({
					taxRegime: asset.taxRegime,
					transactions: assetTxs,
					marketValuations: selectedValuations,
					asOfDate
				});

	return normalizeNonRfPosition(pos);
}

/**
 * Normalize a Renda Fixa position summary into uniform portfolio metrics.
 */
function normalizeRfPosition(pos: FixedIncomePositionSummary): PositionMetrics {
	const oldestLot = pos.lots.length > 0 ? pos.lots[0] : null;
	return {
		isOpen: pos.ledger.openQuantity.gt(ZERO),
		openQuantity: pos.ledger.openQuantity,
		totalInvested: pos.ledger.totalInvested,
		remainingCostBasis: pos.ledger.remainingCostBasis,
		totalIncomeNet: pos.ledger.totalCouponsNet,
		totalAmortizationsNet: pos.ledger.totalAmortizationsNet,
		totalSalesNet: pos.ledger.totalSalesNet,
		totalCashReceivedNet: pos.ledger.totalCashReceivedNet,
		curve: {
			grossValue: pos.curve.totalCurveValue,
			estimatedIr: pos.estimatedIrCurve,
			netValue: pos.netCurveValue,
			totalReturnGross: pos.totalReturnCurve,
			totalReturnPercentGross: pos.totalReturnPercentCurve,
			totalReturnNet: pos.netTotalReturnCurve,
			totalReturnPercentNet: pos.netTotalReturnPercentCurve,
			xirrGross: pos.xirrCurveGross,
			xirrNet: pos.xirrCurveNet
		},
		market: pos.market
			? {
					grossValue: pos.market.totalValue,
					estimatedIr: pos.market.estimatedIr,
					netValue: pos.market.netValue,
					totalReturnGross: pos.market.totalReturn,
					totalReturnPercentGross: pos.market.totalReturnPercent,
					totalReturnNet: pos.market.netTotalReturn,
					totalReturnPercentNet: pos.market.netTotalReturnPercent,
					xirrGross: pos.market.xirrGross,
					xirrNet: pos.market.xirrNet
				}
			: null,
		buyDate: oldestLot?.date ?? null,
		holdingDays: oldestLot?.daysHeld ?? null,
		isEstimated: pos.curve.isEstimated,
		priceSource: 'CURVE'
	};
}

/**
 * Normalize a Fundo or Variable Income position summary into uniform portfolio metrics.
 */
function normalizeNonRfPosition(
	pos: FundPositionSummary | VariableIncomePositionSummary
): PositionMetrics {
	const buyInfo =
		'lots' in pos
			? {
					buyDate: pos.lots.length > 0 ? pos.lots[0].date : null,
					holdingDays: pos.lots.length > 0 ? pos.lots[0].daysHeld : null
				}
			: { buyDate: pos.firstBuyDate, holdingDays: pos.daysHeld };
	return {
		isOpen: pos.ledger.openQuantity.gt(ZERO),
		openQuantity: pos.ledger.openQuantity,
		totalInvested: pos.ledger.totalInvested,
		remainingCostBasis: pos.ledger.remainingCostBasis,
		totalIncomeNet: pos.ledger.totalDividendsNet.plus(pos.ledger.totalJcpNet),
		totalAmortizationsNet: pos.ledger.totalAmortizationsNet,
		totalSalesNet: pos.ledger.totalSalesNet,
		totalCashReceivedNet: pos.ledger.totalCashReceivedNet,
		curve: {
			grossValue: pos.currentGrossValue,
			estimatedIr: pos.estimatedIr,
			netValue: pos.currentNetValue,
			totalReturnGross: pos.totalReturnGross,
			totalReturnPercentGross: pos.totalReturnPercentGross,
			totalReturnNet: pos.totalReturnNet,
			totalReturnPercentNet: pos.totalReturnPercentNet,
			xirrGross: pos.xirrGross,
			xirrNet: pos.xirrNet
		},
		market: pos.hasMarketValuation
			? {
					grossValue: pos.currentGrossValue,
					estimatedIr: pos.estimatedIr,
					netValue: pos.currentNetValue,
					totalReturnGross: pos.totalReturnGross,
					totalReturnPercentGross: pos.totalReturnPercentGross,
					totalReturnNet: pos.totalReturnNet,
					totalReturnPercentNet: pos.totalReturnPercentNet,
					xirrGross: pos.xirrGross,
					xirrNet: pos.xirrNet
				}
			: null,
		...buyInfo,
		isEstimated: false,
		priceSource: pos.priceSource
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
