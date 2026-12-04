/**
 * Unified multi-class portfolio asset listing, detail, and global transaction
 * listing services covering Renda Fixa, FIIs, ETFs, Fundos, and Ações.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq } from 'drizzle-orm';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/assets/funds/position';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/assets/variable-income/position';
import { ZERO } from '#lib/finance/decimal';
import type { AssetClass, Indexer, RfType, TaxRegime } from '#lib/finance/interfaces';
import type { PriceSource } from '#lib/finance/valuation';
import type { UserDb } from '#lib/server/db';
import { assets, fixedIncomeTerms, transactions } from '#lib/server/db/schema';
import {
	type EvaluatedAssetResult,
	evaluatePortfolioAssets
} from '#lib/server/portfolio/evaluator';
import {
	type FixedIncomeAssetDetail,
	getFixedIncomeAssetDetail
} from '#lib/server/portfolio/fixed-income';
import {
	loadAssetRelations,
	type LoadedAsset,
	mergeAssetValuations,
	toTransactionRow,
	toValuationRow,
	type TransactionRow,
	type ValuationRow
} from '#lib/server/portfolio/loader';
import { getTodayIsoDate, type IsoDate } from '#lib/utils/date';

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
	rate: Decimal | null;
	maturityDate: IsoDate | null;
	openQuantity: Decimal;
	remainingCostBasis: Decimal | null;
	curve: {
		grossValue: Decimal;
		netValue: Decimal;
		totalReturnGross: Decimal;
		totalReturnPercentGross: Decimal | null;
		totalReturnNet: Decimal;
		totalReturnPercentNet: Decimal | null;
		xirrGross: Decimal | null;
		xirrNet: Decimal | null;
	} | null;
	market: { grossValue: Decimal; netValue: Decimal } | null;
	buyDate: IsoDate | null;
	holdingDays: number | null;
	portfolioShare: Decimal | null;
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
	onlineSyncEnabled: boolean;
	taxRegime: TaxRegime;
	issuer: string | null;
	notes: string | null;
}

export type AssetDetail =
	| ({ kind: 'RENDA_FIXA' } & FixedIncomeAssetDetail)
	| {
			kind: 'VARIABLE';
			asset: NonRfAssetHeader;
			position: VariableIncomePositionSummary | null;
			evaluationError: string | null;
			transactions: TransactionRow[];
			valuations: ValuationRow[];
	  }
	| {
			kind: 'FUNDO';
			asset: NonRfAssetHeader;
			position: FundPositionSummary | null;
			evaluationError: string | null;
			transactions: TransactionRow[];
			valuations: ValuationRow[];
	  };

/**
 * List all portfolio assets across every class with evaluated position metrics.
 */
export function listAllAssets(ctx: UserDb, asOfDate = getTodayIsoDate()): PortfolioAssetListItem[] {
	return evaluatePortfolioAssets(ctx, asOfDate).map(toAssetListItem);
}

/**
 * List minimal asset metadata for dropdowns owned by the current user.
 */
export function listAssetOptions(
	ctx: UserDb
): Array<{ id: number; name: string; assetClass: AssetClass }> {
	return ctx.db
		.select({ id: assets.id, name: assets.name, assetClass: assets.assetClass })
		.from(assets)
		.where(eq(assets.userId, ctx.userId))
		.orderBy(asc(assets.name))
		.all();
}

/**
 * Load full detail for any portfolio asset (Renda Fixa, Fundo, FII, ETF, or Ação).
 */
export function getAssetDetail(
	ctx: UserDb,
	assetId: number,
	asOfDate = getTodayIsoDate(),
	projectToDate?: IsoDate | null
): AssetDetail | null {
	const assetRow = ctx.db
		.select()
		.from(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
		.get();
	if (!assetRow) return null;

	if (assetRow.assetClass === 'RENDA_FIXA') {
		const rfDetail = getFixedIncomeAssetDetail(ctx, assetId, asOfDate, projectToDate);
		return rfDetail ? { kind: 'RENDA_FIXA', ...rfDetail } : null;
	}

	const trimmedTicker = assetRow.ticker?.trim();
	const onlineSymbol = assetRow.onlineSyncEnabled && trimmedTicker ? trimmedTicker : null;
	const {
		brokerName,
		transactions: assetTxs,
		valuations: assetVals,
		onlineValuations
	} = loadAssetRelations(ctx, assetId, assetRow.brokerId, onlineSymbol);

	const header: NonRfAssetHeader = {
		id: assetRow.id,
		name: assetRow.name,
		ticker: assetRow.ticker,
		brokerId: assetRow.brokerId ?? null,
		brokerName,
		assetClass: assetRow.assetClass,
		onlineSyncEnabled: assetRow.onlineSyncEnabled,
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
			marketValuations: mergeAssetValuations(
				assetVals,
				onlineValuations,
				assetRow.onlineSyncEnabled
			),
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
 * Convert an EvaluatedAssetResult into a lean PortfolioAssetListItem.
 */
function toAssetListItem(result: EvaluatedAssetResult): PortfolioAssetListItem {
	const meta = buildAssetMetadata(result.loaded);

	if (!result.ok) {
		return {
			...meta,
			openQuantity: ZERO,
			remainingCostBasis: null,
			curve: null,
			market: null,
			buyDate: null,
			holdingDays: null,
			portfolioShare: null,
			isEstimated: false,
			priceSource: meta.assetClass === 'RENDA_FIXA' ? 'CURVE' : 'CLOSED',
			evaluationError: result.error
		};
	}

	const { metrics } = result;
	return {
		...meta,
		openQuantity: metrics.openQuantity,
		remainingCostBasis: metrics.remainingCostBasis,
		curve: metrics.curve,
		market: metrics.market,
		buyDate: metrics.buyDate,
		holdingDays: metrics.holdingDays,
		portfolioShare: metrics.portfolioShare,
		isEstimated: metrics.isEstimated,
		priceSource: metrics.priceSource,
		evaluationError: null
	};
}

/**
 * List all transactions across the portfolio ordered newest-first for the global Ledger view.
 */
export function listGlobalTransactions(ctx: UserDb): TransactionRow[] {
	const rows = ctx.db
		.select({
			tx: transactions,
			assetName: assets.name,
			assetClass: assets.assetClass,
			indexer: fixedIncomeTerms.indexer
		})
		.from(transactions)
		.innerJoin(assets, eq(transactions.assetId, assets.id))
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.userId, ctx.userId))
		.orderBy(desc(transactions.date), desc(transactions.id))
		.all();

	return rows.map(({ tx, assetName, assetClass, indexer }) =>
		toTransactionRow(tx, { assetName, assetClass, indexer })
	);
}

/**
 * Extract shared asset metadata fields for list items.
 */
function buildAssetMetadata(loaded: LoadedAsset) {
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
 * Evaluate a non-RF position inside a uniform error boundary.
 */
function evaluateSafely<T>(evaluate: () => T): {
	position: T | null;
	evaluationError: string | null;
} {
	try {
		return { position: evaluate(), evaluationError: null };
	} catch (err) {
		return {
			position: null,
			evaluationError: err instanceof Error ? err.message : 'Erro ao avaliar posição.'
		};
	}
}
