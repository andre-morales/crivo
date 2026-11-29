/**
 * Shared server-side portfolio data loader and per-asset evaluator.
 *
 * Centralizes flat SQLite loading, single-asset relation queries, market data
 * context, row mapping, and normalizing each asset's pure finance engine output
 * into a uniform shape shared by listing, detail, and dashboard routes.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { sum, ZERO } from '#lib/finance/decimal';
import type { IndexRateLookup, ProjectionAssumptionsInput } from '#lib/finance/fixed-income/curve';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/fixed-income/position';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/funds/position';
import { resolveAnniversaryConfig } from '#lib/finance/labels';
import type { PriceSource } from '#lib/finance/valuation';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/variable-income/position';
import type { UserDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	benchmarkPrices,
	brokers,
	fixedIncomeTerms,
	type Indexer,
	indexRates,
	type MarketBenchmarkId,
	marketValuations,
	projectionAssumptions,
	transactions,
	type TransactionType
} from '#lib/server/db/schema';
import { DEFAULT_PROJECTION_ASSUMPTIONS } from '#lib/server/portfolio/settings';

export interface MarketDataContext {
	indexRates: IndexRateLookup;
	assumptions: ProjectionAssumptionsInput;
	benchmarkPrices: Partial<Record<MarketBenchmarkId, Map<string, string>>>;
}

export interface TransactionRow {
	id: number;
	assetId: number;
	assetName?: string;
	assetClass?: AssetClass;
	indexer?: Indexer | null;
	type: TransactionType;
	date: string;
	quantity: string | null;
	unitPrice: string | null;
	grossAmount: string;
	taxAmount: string;
	feeAmount: string;
	contractedRate: string | null;
	splitRatio: string | null;
	notes: string | null;
}

export interface ValuationRow {
	id: number;
	date: string;
	unitPrice: string;
	source: string;
	notes: string | null;
}

export interface LoadedPortfolioAsset {
	asset: typeof assets.$inferSelect;
	terms: typeof fixedIncomeTerms.$inferSelect | null;
	brokerName: string | null;
	transactions: Array<typeof transactions.$inferSelect>;
	valuations: Array<typeof marketValuations.$inferSelect>;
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
	grossValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
	market: {
		grossValue: Decimal;
		estimatedIr: Decimal;
		netValue: Decimal;
	} | null;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
	buyDate: string | null;
	holdingDays: number | null;
	isEstimated: boolean;
	priceSource: PriceSource | 'CURVE';
}

export interface CompletePositionMetrics extends PositionMetrics {
	portfolioShare: Decimal | null;
}

export type EvaluatedAssetResult =
	| {
			ok: true;
			loaded: LoadedPortfolioAsset;
			metrics: CompletePositionMetrics;
	  }
	| {
			ok: false;
			loaded: LoadedPortfolioAsset;
			error: string;
	  };

/**
 * Load all portfolio assets, transactions, valuations, brokers, and BCB market data
 * for the current user in flat queries and evaluate each asset as of `asOfDate`.
 */
export function evaluatePortfolioAssets(ctx: UserDb, asOfDate: string): EvaluatedAssetResult[] {
	const rows = ctx.db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.userId, ctx.userId))
		.orderBy(asc(assets.name))
		.all();

	if (rows.length === 0) return [];

	const assetIds = rows.map((row) => row.asset.id);
	const marketData = loadMarketDataContext(ctx);
	const brokerRows = ctx.db.select().from(brokers).where(eq(brokers.userId, ctx.userId)).all();
	const brokerNameById = new Map(brokerRows.map((b) => [b.id, b.name]));
	const txsByAsset = groupByAssetId(
		ctx.db.select().from(transactions).where(inArray(transactions.assetId, assetIds)).all()
	);
	const valsByAsset = groupByAssetId(
		ctx.db.select().from(marketValuations).where(inArray(marketValuations.assetId, assetIds)).all()
	);

	const rawResults = rows.map(({ asset, terms }) => {
		const loaded: LoadedPortfolioAsset = {
			asset,
			terms,
			brokerName: asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null,
			transactions: txsByAsset.get(asset.id) ?? [],
			valuations: valsByAsset.get(asset.id) ?? []
		};

		try {
			return {
				ok: true as const,
				loaded,
				metrics: evaluateSingleAsset(loaded, asOfDate, marketData)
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
		rawResults.flatMap((res) => (res.ok && res.metrics.isOpen ? [res.metrics.grossValue] : []))
	);

	return rawResults.map((res) => {
		if (!res.ok) return res;
		const portfolioShare =
			res.metrics.isOpen && totalOpenGross.gt(ZERO)
				? res.metrics.grossValue.div(totalOpenGross)
				: null;
		return {
			ok: true,
			loaded: res.loaded,
			metrics: { ...res.metrics, portfolioShare }
		};
	});
}

interface AssetRelations {
	brokerName: string | null;
	transactions: Array<typeof transactions.$inferSelect>;
	valuations: Array<typeof marketValuations.$inferSelect>;
}

/**
 * Load an asset's broker name, transactions, and market valuations (newest-first)
 * for single-asset detail views.
 */
export function loadAssetRelations(
	ctx: UserDb,
	assetId: number,
	brokerId: number | null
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
		.from(marketValuations)
		.where(eq(marketValuations.assetId, assetId))
		.orderBy(desc(marketValuations.date), desc(marketValuations.id))
		.all();

	return {
		brokerName: brokerRow?.name ?? null,
		transactions: assetTxs,
		valuations: assetVals
	};
}

/**
 * Load cached BCB index rates and user projection assumptions from SQLite
 * into the pure structures consumed by the curve engine.
 */
export function loadMarketDataContext(ctx: UserDb): MarketDataContext {
	const rateRows = ctx.db.select().from(indexRates).all();
	const cdi = new Map<string, string>();
	const selic = new Map<string, string>();
	const ipca = new Map<string, string>();

	for (const row of rateRows) {
		if (row.indexName === 'CDI') cdi.set(row.date, row.value);
		else if (row.indexName === 'SELIC') selic.set(row.date, row.value);
		else ipca.set(row.date, row.value);
	}

	const assumptionRows = ctx.db
		.select()
		.from(projectionAssumptions)
		.where(eq(projectionAssumptions.userId, ctx.userId))
		.all();
	const assumptions: ProjectionAssumptionsInput = { ...DEFAULT_PROJECTION_ASSUMPTIONS };
	for (const row of assumptionRows) {
		assumptions[row.indexName] = row.annualRate;
	}

	const priceRows = ctx.db.select().from(benchmarkPrices).all();
	const pricesByBenchmark: Partial<Record<MarketBenchmarkId, Map<string, string>>> = {};
	for (const row of priceRows) {
		let map = pricesByBenchmark[row.benchmarkId];
		if (!map) {
			map = new Map<string, string>();
			pricesByBenchmark[row.benchmarkId] = map;
		}
		map.set(row.date, row.closePrice);
	}

	return {
		indexRates: {
			dailyRates: { CDI: cdi, SELIC: selic },
			monthlyRates: { IPCA: ipca }
		},
		assumptions,
		benchmarkPrices: pricesByBenchmark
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
 * Map a raw SQLite market valuation row into a plain serializable ValuationRow.
 */
export function toValuationRow(val: typeof marketValuations.$inferSelect): ValuationRow {
	return {
		id: val.id,
		date: val.date,
		unitPrice: val.unitPrice,
		source: val.source,
		notes: val.notes
	};
}

/**
 * Dispatch a loaded portfolio asset to its pure finance engine and normalize the result.
 */
function evaluateSingleAsset(
	loaded: LoadedPortfolioAsset,
	asOfDate: string,
	marketData: MarketDataContext
): PositionMetrics {
	const { asset, terms, transactions: assetTxs, valuations: assetVals } = loaded;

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
			marketValuations: assetVals,
			asOfDate,
			indexRates: marketData.indexRates,
			assumptions: marketData.assumptions
		});
		return normalizeRfPosition(pos);
	}

	const pos =
		asset.assetClass === 'FUNDO'
			? evaluateFundPosition({
					taxRegime: asset.taxRegime,
					transactions: assetTxs,
					marketValuations: assetVals,
					asOfDate
				})
			: evaluateVariableIncomePosition({
					taxRegime: asset.taxRegime,
					transactions: assetTxs,
					marketValuations: assetVals,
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
		grossValue: pos.curve.totalCurveValue,
		estimatedIr: pos.estimatedIrCurve,
		netValue: pos.netCurveValue,
		market: pos.market
			? {
					grossValue: pos.market.totalValue,
					estimatedIr: pos.market.estimatedIr,
					netValue: pos.market.netValue
				}
			: null,
		totalReturnGross: pos.totalReturnCurve,
		totalReturnPercentGross: pos.totalReturnPercentCurve,
		totalReturnNet: pos.netTotalReturnCurve,
		totalReturnPercentNet: pos.netTotalReturnPercentCurve,
		xirrGross: pos.xirrCurveGross,
		xirrNet: pos.xirrCurveNet,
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
		grossValue: pos.currentGrossValue,
		estimatedIr: pos.estimatedIr,
		netValue: pos.currentNetValue,
		market: pos.hasMarketValuation
			? {
					grossValue: pos.currentGrossValue,
					estimatedIr: pos.estimatedIr,
					netValue: pos.currentNetValue
				}
			: null,
		totalReturnGross: pos.totalReturnGross,
		totalReturnPercentGross: pos.totalReturnPercentGross,
		totalReturnNet: pos.totalReturnNet,
		totalReturnPercentNet: pos.totalReturnPercentNet,
		xirrGross: pos.xirrGross,
		xirrNet: pos.xirrNet,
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
