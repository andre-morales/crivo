/**
 * Server-side portfolio asset evaluator and position normalizer.
 *
 * Dispatches loaded portfolio assets to their pure finance engines (Renda Fixa,
 * Fundos, and Renda Variável) and normalizes each result into a uniform shape
 * shared by listing, comparison, and dashboard routes.
 */
import type Decimal from 'decimal.js';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/assets/fixed-income/position';
import { evaluateFundPosition, type FundPositionSummary } from '#lib/finance/assets/funds/position';
import {
	evaluateVariableIncomePosition,
	type VariableIncomePositionSummary
} from '#lib/finance/assets/variable-income/position';
import { sum, ZERO } from '#lib/finance/decimal';
import type { PriceSource } from '#lib/finance/valuation';
import type { UserDb } from '#lib/server/db';
import {
	type LoadedAsset,
	loadPortfolioAssets,
	resolveLoadedFixedIncomeTerms,
	selectAssetValuations
} from '#lib/server/portfolio/loader';
import { MarketDataProvider } from '#lib/server/portfolio/market-data';
import type { IsoDate } from '#lib/utils/date';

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
	loaded: LoadedAsset;
	metrics: CompletePositionMetrics;
}

export type EvaluatedAssetResult =
	| ({ ok: true } & EvaluatedAssetOk)
	| {
			ok: false;
			loaded: LoadedAsset;
			error: string;
	  };

/**
 * Load all portfolio assets for the current user and evaluate each asset as of `asOfDate`.
 */
export function evaluatePortfolioAssets(
	ctx: UserDb,
	asOfDate: IsoDate,
	marketProvider?: MarketDataProvider
): EvaluatedAssetResult[] {
	const loadedAssets = loadPortfolioAssets(ctx);
	if (loadedAssets.length === 0) return [];

	const provider = marketProvider ?? new MarketDataProvider(ctx);
	const rawResults = loadedAssets.map((loaded) => {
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
 * Dispatch a loaded portfolio asset to its pure finance engine and normalize the result.
 */
function evaluateSingleAsset(
	loaded: LoadedAsset,
	asOfDate: IsoDate,
	marketProvider: MarketDataProvider
): PositionMetrics {
	const { asset, terms, transactions: assetTxs } = loaded;
	const selectedValuations = selectAssetValuations(loaded);
	const resolvedTerms = resolveLoadedFixedIncomeTerms(loaded);

	if (asset.assetClass === 'RENDA_FIXA' && terms && resolvedTerms) {
		const pos = evaluateFixedIncomePosition({
			terms: {
				...terms,
				anniversaryDay: resolvedTerms.anniversaryDay,
				useLotDateAnniversary: resolvedTerms.useLotDateAnniversary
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
		curve: pos.curve,
		market: pos.market,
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
	const valuationMetrics: PositionValuationMetrics = {
		grossValue: pos.currentGrossValue,
		estimatedIr: pos.estimatedIr,
		netValue: pos.currentNetValue,
		totalReturnGross: pos.totalReturnGross,
		totalReturnPercentGross: pos.totalReturnPercentGross,
		totalReturnNet: pos.totalReturnNet,
		totalReturnPercentNet: pos.totalReturnPercentNet,
		xirrGross: pos.xirrGross,
		xirrNet: pos.xirrNet
	};
	return {
		isOpen: pos.ledger.openQuantity.gt(ZERO),
		openQuantity: pos.ledger.openQuantity,
		totalInvested: pos.ledger.totalInvested,
		remainingCostBasis: pos.ledger.remainingCostBasis,
		totalIncomeNet: pos.ledger.totalDividendsNet.plus(pos.ledger.totalJcpNet),
		totalAmortizationsNet: pos.ledger.totalAmortizationsNet,
		totalSalesNet: pos.ledger.totalSalesNet,
		totalCashReceivedNet: pos.ledger.totalCashReceivedNet,
		curve: valuationMetrics,
		market: pos.hasMarketValuation ? valuationMetrics : null,
		...buyInfo,
		isEstimated: false,
		priceSource: pos.priceSource
	};
}
