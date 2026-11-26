/**
 * Unified multi-class portfolio asset listing and detail services covering
 * Renda Fixa, FIIs, ETFs, Fundos, and Ações.
 */
import { desc, eq } from 'drizzle-orm';
import { type Serialized, serializeDecimals } from '#lib/finance/decimal';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/funds/position';
import type { PriceSource } from '#lib/finance/valuation';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/variable-income/position';
import type { CrivoDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	brokers,
	type Indexer,
	marketValuations,
	type RfType,
	type TaxRegime,
	transactions
} from '#lib/server/db/schema';
import {
	type FixedIncomeAssetDetail,
	getFixedIncomeAssetDetail
} from '#lib/server/portfolio/fixed-income';
import {
	type EvaluatedAssetResult,
	evaluatePortfolioAssets,
	type LoadedPortfolioAsset,
	toTransactionRow,
	toValuationRow,
	type TransactionRow,
	type ValuationRow
} from '#lib/server/portfolio/loader';
import { getTodayIsoDate } from '#lib/utils/date';

export type SerializedVariablePosition = Serialized<VariableIncomePositionSummary>;
export type SerializedFundPosition = Serialized<FundPositionSummary>;

export interface PortfolioAssetListItem {
	id: number;
	name: string;
	ticker: string | null;
	brokerId: number | null;
	brokerName: string | null;
	assetClass: AssetClass;
	rfType: RfType | null;
	taxRegime: TaxRegime;
	issuer: string | null;
	indexer: Indexer | null;
	rate: string | null;
	maturityDate: string | null;
	openQuantity: string;
	remainingCostBasis: string | null;
	currentValue: string | null;
	netCurrentValue: string | null;
	marketValue: string | null;
	netMarketValue: string | null;
	totalReturn: string | null;
	totalReturnPercent: string | null;
	netTotalReturn: string | null;
	isEstimated: boolean;
	priceSource: PriceSource | 'CURVE';
	evaluationError: string | null;
}

export interface NonRfAssetHeader {
	id: number;
	name: string;
	ticker: string | null;
	brokerId: number | null;
	brokerName: string | null;
	assetClass: Exclude<AssetClass, 'RENDA_FIXA'>;
	taxRegime: TaxRegime;
	issuer: string | null;
	notes: string | null;
}

export type AssetDetail =
	| ({ kind: 'RENDA_FIXA' } & FixedIncomeAssetDetail)
	| {
			kind: 'VARIABLE';
			asset: NonRfAssetHeader;
			position: SerializedVariablePosition | null;
			evaluationError: string | null;
			transactions: TransactionRow[];
			valuations: ValuationRow[];
	  }
	| {
			kind: 'FUNDO';
			asset: NonRfAssetHeader;
			position: SerializedFundPosition | null;
			evaluationError: string | null;
			transactions: TransactionRow[];
			valuations: ValuationRow[];
	  };

/**
 * List all portfolio assets across every class with evaluated position metrics.
 */
export function listAllAssets(db: CrivoDb, asOfDate = getTodayIsoDate()): PortfolioAssetListItem[] {
	return evaluatePortfolioAssets(db, asOfDate).map(toAssetListItem);
}

/**
 * Load full detail for any portfolio asset (Renda Fixa, Fundo, FII, ETF, or Ação).
 */
export function getAssetDetail(
	db: CrivoDb,
	assetId: number,
	asOfDate = getTodayIsoDate(),
	projectToDate?: string | null
): AssetDetail | null {
	const assetRow = db.select().from(assets).where(eq(assets.id, assetId)).get();
	if (!assetRow) return null;

	if (assetRow.assetClass === 'RENDA_FIXA') {
		const rfDetail = getFixedIncomeAssetDetail(db, assetId, asOfDate, projectToDate);
		return rfDetail ? { kind: 'RENDA_FIXA', ...rfDetail } : null;
	}

	const brokerRow = assetRow.brokerId
		? db.select({ name: brokers.name }).from(brokers).where(eq(brokers.id, assetRow.brokerId)).get()
		: null;

	const assetTxs = db
		.select()
		.from(transactions)
		.where(eq(transactions.assetId, assetId))
		.orderBy(desc(transactions.date), desc(transactions.id))
		.all();

	const assetVals = db
		.select()
		.from(marketValuations)
		.where(eq(marketValuations.assetId, assetId))
		.orderBy(desc(marketValuations.date), desc(marketValuations.id))
		.all();

	const header: NonRfAssetHeader = {
		id: assetRow.id,
		name: assetRow.name,
		ticker: assetRow.ticker,
		brokerId: assetRow.brokerId ?? null,
		brokerName: brokerRow?.name ?? null,
		assetClass: assetRow.assetClass,
		taxRegime: assetRow.taxRegime,
		issuer: assetRow.issuer,
		notes: assetRow.notes
	};
	const serializedTxs = assetTxs.map((tx) => toTransactionRow(tx));
	const serializedVals = assetVals.map(toValuationRow);

	if (assetRow.assetClass === 'FUNDO') {
		const { position, evaluationError } = evaluateSafely(() =>
			evaluateFundPosition({
				taxRegime: assetRow.taxRegime,
				transactions: assetTxs,
				marketValuations: assetVals,
				asOfDate
			})
		);
		return {
			kind: 'FUNDO',
			asset: header,
			position,
			evaluationError,
			transactions: serializedTxs,
			valuations: serializedVals
		};
	}

	const { position, evaluationError } = evaluateSafely(() =>
		evaluateVariableIncomePosition({
			taxRegime: assetRow.taxRegime,
			transactions: assetTxs,
			marketValuations: assetVals,
			asOfDate
		})
	);
	return {
		kind: 'VARIABLE',
		asset: header,
		position,
		evaluationError,
		transactions: serializedTxs,
		valuations: serializedVals
	};
}

/**
 * Convert an EvaluatedAssetResult into a lean raw-decimal PortfolioAssetListItem.
 */
function toAssetListItem(result: EvaluatedAssetResult): PortfolioAssetListItem {
	const meta = buildAssetMetadata(result.loaded);

	if (!result.ok) {
		return {
			...meta,
			openQuantity: '0',
			remainingCostBasis: null,
			currentValue: null,
			netCurrentValue: null,
			marketValue: null,
			netMarketValue: null,
			totalReturn: null,
			totalReturnPercent: null,
			netTotalReturn: null,
			isEstimated: false,
			priceSource: meta.assetClass === 'RENDA_FIXA' ? 'CURVE' : 'CLOSED',
			evaluationError: result.error
		};
	}

	if (result.kind === 'RENDA_FIXA') {
		const { position: pos } = result;
		return {
			...meta,
			openQuantity: pos.ledger.openQuantity.toFixed(),
			remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
			currentValue: pos.curve.totalCurveValue.toFixed(),
			netCurrentValue: pos.netCurveValue.toFixed(),
			marketValue: pos.market ? pos.market.totalValue.toFixed() : null,
			netMarketValue: pos.market ? pos.market.netValue.toFixed() : null,
			totalReturn: pos.totalReturnCurve.toFixed(),
			totalReturnPercent: pos.totalReturnPercentCurve
				? pos.totalReturnPercentCurve.toFixed()
				: null,
			netTotalReturn: pos.netTotalReturnCurve.toFixed(),
			isEstimated: pos.curve.isEstimated,
			priceSource: 'CURVE',
			evaluationError: null
		};
	}

	const { position: pos } = result;
	return {
		...meta,
		openQuantity: pos.ledger.openQuantity.toFixed(),
		remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
		currentValue: pos.currentGrossValue.toFixed(),
		netCurrentValue: pos.currentNetValue.toFixed(),
		marketValue: pos.hasMarketValuation ? pos.currentGrossValue.toFixed() : null,
		netMarketValue: pos.hasMarketValuation ? pos.currentNetValue.toFixed() : null,
		totalReturn: pos.totalReturnGross.toFixed(),
		totalReturnPercent: pos.totalReturnPercentGross ? pos.totalReturnPercentGross.toFixed() : null,
		netTotalReturn: pos.totalReturnNet.toFixed(),
		isEstimated: false,
		priceSource: pos.priceSource,
		evaluationError: null
	};
}

/**
 * Extract shared asset metadata fields for list items.
 */
function buildAssetMetadata(loaded: LoadedPortfolioAsset) {
	const { asset, terms, brokerName } = loaded;
	return {
		id: asset.id,
		name: asset.name,
		ticker: asset.ticker,
		brokerId: asset.brokerId ?? null,
		brokerName,
		assetClass: asset.assetClass,
		rfType: asset.rfType,
		taxRegime: asset.taxRegime,
		issuer: asset.issuer,
		indexer: terms?.indexer ?? null,
		rate: terms?.rate ?? null,
		maturityDate: terms?.maturityDate ?? null
	};
}

/**
 * Evaluate and serialize a non-RF position inside a uniform error boundary.
 */
function evaluateSafely<T>(evaluate: () => T): {
	position: Serialized<T> | null;
	evaluationError: string | null;
} {
	try {
		return { position: serializeDecimals(evaluate()), evaluationError: null };
	} catch (err) {
		return {
			position: null,
			evaluationError: err instanceof Error ? err.message : 'Erro ao avaliar posição.'
		};
	}
}
