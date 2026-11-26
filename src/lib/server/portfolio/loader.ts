/**
 * Shared server-side portfolio data loader and per-asset evaluator.
 *
 * Centralizes flat SQLite loading, market data context, row mapping, and
 * dispatching each asset to its pure finance engine so listing, detail,
 * dashboard, and batch valuation routes share one code path.
 */
import { asc, eq } from 'drizzle-orm';
import type { IndexRateLookup, ProjectionAssumptionsInput } from '#lib/finance/fixed-income/curve';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/fixed-income/position';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/funds/position';
import { resolveAnniversaryConfig } from '#lib/finance/labels';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/variable-income/position';
import type { CrivoDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	brokers,
	fixedIncomeTerms,
	type Indexer,
	type IndexName,
	indexRates,
	marketValuations,
	projectionAssumptions,
	transactions,
	type TransactionType
} from '#lib/server/db/schema';

const DEFAULT_ASSUMPTIONS: Record<IndexName, string> = {
	CDI: '0.115',
	SELIC: '0.1175',
	IPCA: '0.045'
};

export interface MarketDataContext {
	indexRates: IndexRateLookup;
	assumptions: ProjectionAssumptionsInput;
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

export type EvaluatedAssetResult =
	| {
			ok: true;
			kind: 'RENDA_FIXA';
			loaded: LoadedPortfolioAsset;
			terms: typeof fixedIncomeTerms.$inferSelect;
			position: FixedIncomePositionSummary;
	  }
	| {
			ok: true;
			kind: 'FUNDO';
			loaded: LoadedPortfolioAsset;
			position: FundPositionSummary;
	  }
	| {
			ok: true;
			kind: 'VARIABLE';
			loaded: LoadedPortfolioAsset;
			position: VariableIncomePositionSummary;
	  }
	| {
			ok: false;
			loaded: LoadedPortfolioAsset;
			error: string;
	  };

/**
 * Load all portfolio assets, transactions, valuations, brokers, and BCB market data
 * in flat queries and evaluate each asset as of `asOfDate`.
 */
export function evaluatePortfolioAssets(db: CrivoDb, asOfDate: string): EvaluatedAssetResult[] {
	const rows = db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.orderBy(asc(assets.name))
		.all();

	if (rows.length === 0) return [];

	const marketData = loadMarketDataContext(db);
	const brokerRows = db.select().from(brokers).all();
	const brokerNameById = new Map(brokerRows.map((b) => [b.id, b.name]));
	const txsByAsset = groupByAssetId(db.select().from(transactions).all());
	const valsByAsset = groupByAssetId(db.select().from(marketValuations).all());

	return rows.map(({ asset, terms }) => {
		const loaded: LoadedPortfolioAsset = {
			asset,
			terms,
			brokerName: asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null,
			transactions: txsByAsset.get(asset.id) ?? [],
			valuations: valsByAsset.get(asset.id) ?? []
		};

		try {
			return evaluateSingleAsset(loaded, asOfDate, marketData);
		} catch (err) {
			return {
				ok: false,
				loaded,
				error: err instanceof Error ? err.message : 'Erro ao avaliar posição.'
			};
		}
	});
}

/**
 * Load cached BCB index rates and global projection assumptions from SQLite
 * into the pure structures consumed by the curve engine.
 */
export function loadMarketDataContext(db: CrivoDb): MarketDataContext {
	const rateRows = db.select().from(indexRates).all();
	const cdi = new Map<string, string>();
	const selic = new Map<string, string>();
	const ipca = new Map<string, string>();

	for (const row of rateRows) {
		if (row.indexName === 'CDI') cdi.set(row.date, row.value);
		else if (row.indexName === 'SELIC') selic.set(row.date, row.value);
		else ipca.set(row.date, row.value);
	}

	const assumptionRows = db.select().from(projectionAssumptions).all();
	const assumptions: ProjectionAssumptionsInput = { ...DEFAULT_ASSUMPTIONS };
	for (const row of assumptionRows) {
		assumptions[row.indexName] = row.annualRate;
	}

	return {
		indexRates: {
			dailyRates: { CDI: cdi, SELIC: selic },
			monthlyRates: { IPCA: ipca }
		},
		assumptions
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
 * Dispatch a loaded portfolio asset to its class-specific pure finance engine.
 */
function evaluateSingleAsset(
	loaded: LoadedPortfolioAsset,
	asOfDate: string,
	marketData: MarketDataContext
): EvaluatedAssetResult {
	const { asset, terms, transactions: assetTxs, valuations: assetVals } = loaded;

	if (asset.assetClass === 'RENDA_FIXA' && terms) {
		const annConfig = resolveAnniversaryConfig({
			rfType: asset.rfType,
			indexer: terms.indexer,
			anniversaryDayOverride: terms.anniversaryDay,
			issueDate: terms.issueDate
		});
		const position = evaluateFixedIncomePosition({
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
		return { ok: true, kind: 'RENDA_FIXA', loaded, terms, position };
	}

	if (asset.assetClass === 'FUNDO') {
		const position = evaluateFundPosition({
			taxRegime: asset.taxRegime,
			transactions: assetTxs,
			marketValuations: assetVals,
			asOfDate
		});
		return { ok: true, kind: 'FUNDO', loaded, position };
	}

	const position = evaluateVariableIncomePosition({
		taxRegime: asset.taxRegime,
		transactions: assetTxs,
		marketValuations: assetVals,
		asOfDate
	});
	return { ok: true, kind: 'VARIABLE', loaded, position };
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
