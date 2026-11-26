/**
 * Server-side consolidated portfolio dashboard service.
 *
 * Loads all portfolio assets (Renda Fixa, FII, ETF, Fundo, Ação), transactions,
 * valuations, and market data in flat queries, evaluates each position, and
 * aggregates portfolio-wide KPIs and allocation breakdowns.
 */
import type Decimal from 'decimal.js';
import { asc, eq } from 'drizzle-orm';
import { formatBRL, formatPercent, HUNDRED, ZERO } from '#lib/finance/decimal';
import {
	ASSET_CLASS_LABELS,
	formatIndexerRate,
	INDEXER_LABELS,
	MATURITY_BUCKET_LABELS,
	resolveAnniversaryConfig
} from '#lib/finance/labels';
import {
	aggregatePortfolio,
	type AllocationSlice,
	type ConsolidatedMarketSummary,
	type ConsolidatedPortfolioSummary,
	type PortfolioAssetSnapshot
} from '#lib/finance/portfolio';
import { evaluateFixedIncomePosition } from '#lib/finance/fixed-income/position';
import { evaluateFundPosition } from '#lib/finance/funds/position';
import { evaluateVariableIncomePosition } from '#lib/finance/variable-income/position';
import type { CrivoDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	brokers,
	fixedIncomeTerms,
	type Indexer,
	marketValuations,
	type RfType,
	transactions
} from '#lib/server/db/schema';
import { decimalSign, loadMarketDataContext } from '#lib/server/portfolio/fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

export interface SerializedAllocationSlice {
	key: string;
	label: string;
	grossValueFormatted: string;
	netValueFormatted: string;
	sharePercentFormatted: string;
	sharePercentNumber: number;
	assetCount: number;
}

export interface SerializedDashboardPosition {
	id: number;
	name: string;
	ticker: string | null;
	brokerName: string | null;
	assetClass: AssetClass;
	rfType: RfType | null;
	indexer: Indexer | null;
	rateFormatted: string | null;
	maturityDate: string | null;
	remainingCostBasisFormatted: string;
	curveGross: string;
	curveGrossFormatted: string;
	curveNetFormatted: string;
	marketGross: string | null;
	marketGrossFormatted: string | null;
	marketNetFormatted: string | null;
	totalReturnCurve: string;
	totalReturnCurveFormatted: string;
	totalReturnCurveSign: number;
	totalReturnPercentCurveFormatted: string | null;
	netTotalReturnCurveFormatted: string;
	portfolioShare: string;
	portfolioShareFormatted: string;
	isEstimated: boolean;
	hasMarketValuation: boolean;
}

export interface SerializedDashboardMarket {
	grossFormatted: string;
	estimatedIrFormatted: string;
	netFormatted: string;
	deltaVsCurveGrossFormatted: string;
	deltaVsCurveGrossSign: number;
	deltaPercentVsCurveFormatted: string | null;
	deltaVsCurveNetFormatted: string;
	deltaVsCurveNetSign: number;
	unrealizedGainFormatted: string;
	unrealizedGainSign: number;
	totalReturnGrossFormatted: string;
	totalReturnGrossSign: number;
	totalReturnPercentGrossFormatted: string | null;
	totalReturnNetFormatted: string;
	totalReturnNetSign: number;
	totalReturnPercentNetFormatted: string | null;
	xirrGrossFormatted: string | null;
	xirrGrossSign: number | null;
	xirrNetFormatted: string | null;
	xirrNetSign: number | null;
	markedToMarketCount: number;
	openPositionCount: number;
}

export interface SerializedDashboardSummary {
	asOfDate: string;
	totalAssetCount: number;
	openPositionCount: number;
	estimatedPositionCount: number;
	totalInvestedFormatted: string;
	remainingCostBasisFormatted: string;
	totalCouponsNetFormatted: string;
	totalAmortizationsNetFormatted: string;
	totalSalesNetFormatted: string;
	hasSalesNet: boolean;
	totalCashReceivedNetFormatted: string;
	curveGrossFormatted: string;
	curveEstimatedIrFormatted: string;
	curveNetFormatted: string;
	unrealizedGainCurveFormatted: string;
	unrealizedGainCurveSign: number;
	totalReturnCurveGrossFormatted: string;
	totalReturnCurveGrossSign: number;
	totalReturnCurvePercentGrossFormatted: string | null;
	totalReturnCurveNetFormatted: string;
	totalReturnCurveNetSign: number;
	totalReturnCurvePercentNetFormatted: string | null;
	xirrCurveGrossFormatted: string | null;
	xirrCurveGrossSign: number | null;
	xirrCurveNetFormatted: string | null;
	xirrCurveNetSign: number | null;
	market: SerializedDashboardMarket | null;
	safety: {
		protectedShareFormatted: string | null;
		protectedGrossFormatted: string;
		unprotectedGrossFormatted: string;
		protectedAssetCount: number;
		unprotectedAssetCount: number;
	};
	byAssetClass: SerializedAllocationSlice[];
	byIndexer: SerializedAllocationSlice[];
	byMaturity: SerializedAllocationSlice[];
	openPositions: SerializedDashboardPosition[];
	evaluationErrors: Array<{ assetId: number; assetName: string; error: string }>;
}

interface RawOpenPositionEntry {
	curveGross: Decimal;
	row: Omit<SerializedDashboardPosition, 'portfolioShare' | 'portfolioShareFormatted'>;
}

/**
 * Evaluate all portfolio assets as of `asOfDate` and return consolidated KPIs,
 * allocation breakdowns, and open position summaries for the Dashboard.
 */
export function getPortfolioDashboard(
	db: CrivoDb,
	asOfDate = getTodayIsoDate()
): SerializedDashboardSummary {
	const rows = db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.orderBy(asc(assets.name))
		.all();

	const marketData = loadMarketDataContext(db);
	const brokerRows = db.select().from(brokers).all();
	const brokerNameById = new Map(brokerRows.map((b) => [b.id, b.name]));
	const allTxs = db.select().from(transactions).all();
	const allVals = db.select().from(marketValuations).all();

	const txsByAsset = groupByAssetId(allTxs);
	const valsByAsset = groupByAssetId(allVals);

	const snapshots: PortfolioAssetSnapshot[] = [];
	const openEntries: RawOpenPositionEntry[] = [];
	const evaluationErrors: Array<{ assetId: number; assetName: string; error: string }> = [];

	for (const { asset, terms } of rows) {
		const assetTxs = txsByAsset.get(asset.id) ?? [];
		const assetVals = valsByAsset.get(asset.id) ?? [];
		const brokerName = asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null;

		try {
			const evaluated = evaluateAssetForDashboard({
				asset,
				terms,
				assetTxs,
				assetVals,
				brokerName,
				asOfDate,
				marketData
			});
			snapshots.push(evaluated.snapshot);
			if (evaluated.openEntry) {
				openEntries.push(evaluated.openEntry);
			}
		} catch (err) {
			evaluationErrors.push({
				assetId: asset.id,
				assetName: asset.name,
				error: err instanceof Error ? err.message : 'Erro ao avaliar posição.'
			});
		}
	}

	const summary = aggregatePortfolio(snapshots, asOfDate);
	const openPositions = openEntries
		.sort((a, b) => b.curveGross.comparedTo(a.curveGross))
		.map(({ curveGross, row }) => {
			const share = summary.curveGrossValue.gt(ZERO)
				? curveGross.div(summary.curveGrossValue)
				: ZERO;
			return {
				...row,
				portfolioShare: share.toFixed(),
				portfolioShareFormatted: formatPercent(share, 1)
			};
		});

	return serializeDashboardSummary(summary, openPositions, evaluationErrors);
}

/**
 * Evaluate a single asset row into a portfolio snapshot and optional open position entry.
 */
function evaluateAssetForDashboard(params: {
	asset: typeof assets.$inferSelect;
	terms: typeof fixedIncomeTerms.$inferSelect | null;
	assetTxs: Array<typeof transactions.$inferSelect>;
	assetVals: Array<typeof marketValuations.$inferSelect>;
	brokerName: string | null;
	asOfDate: string;
	marketData: ReturnType<typeof loadMarketDataContext>;
}): { snapshot: PortfolioAssetSnapshot; openEntry: RawOpenPositionEntry | null } {
	const { asset, terms, assetTxs, assetVals, brokerName, asOfDate, marketData } = params;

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

		const isOpen = pos.ledger.openQuantity.gt(ZERO);
		return {
			snapshot: {
				assetId: asset.id,
				assetClass: asset.assetClass,
				rfType: asset.rfType,
				indexer: terms.indexer,
				maturityDate: terms.maturityDate,
				isOpen,
				isEstimated: pos.curve.isEstimated,
				totalInvested: pos.ledger.totalInvested,
				remainingCostBasis: pos.ledger.remainingCostBasis,
				totalCouponsNet: pos.ledger.totalCouponsNet,
				totalAmortizationsNet: pos.ledger.totalAmortizationsNet,
				totalSalesNet: pos.ledger.totalSalesNet,
				totalCashReceivedNet: pos.ledger.totalCashReceivedNet,
				curveGrossValue: pos.curve.totalCurveValue,
				curveEstimatedIr: pos.estimatedIrCurve,
				curveNetValue: pos.netCurveValue,
				market: pos.market
					? {
							grossValue: pos.market.totalValue,
							estimatedIr: pos.market.estimatedIr,
							netValue: pos.market.netValue
						}
					: null,
				transactions: assetTxs
			},
			openEntry: isOpen
				? {
						curveGross: pos.curve.totalCurveValue,
						row: {
							id: asset.id,
							name: asset.name,
							ticker: asset.ticker,
							brokerName,
							assetClass: asset.assetClass,
							rfType: asset.rfType,
							indexer: terms.indexer,
							rateFormatted: formatIndexerRate(terms.indexer, terms.rate),
							maturityDate: terms.maturityDate,
							remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
							curveGross: pos.curve.totalCurveValue.toFixed(),
							curveGrossFormatted: formatBRL(pos.curve.totalCurveValue),
							curveNetFormatted: formatBRL(pos.netCurveValue),
							marketGross: pos.market ? pos.market.totalValue.toFixed() : null,
							marketGrossFormatted: pos.market ? formatBRL(pos.market.totalValue) : null,
							marketNetFormatted: pos.market ? formatBRL(pos.market.netValue) : null,
							totalReturnCurve: pos.totalReturnCurve.toFixed(),
							totalReturnCurveFormatted: formatBRL(pos.totalReturnCurve),
							totalReturnCurveSign: decimalSign(pos.totalReturnCurve),
							totalReturnPercentCurveFormatted: pos.totalReturnPercentCurve
								? formatPercent(pos.totalReturnPercentCurve)
								: null,
							netTotalReturnCurveFormatted: formatBRL(pos.netTotalReturnCurve),
							isEstimated: pos.curve.isEstimated,
							hasMarketValuation: pos.market !== null
						}
					}
				: null
		};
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

	const isOpen = pos.ledger.openQuantity.gt(ZERO);
	return {
		snapshot: {
			assetId: asset.id,
			assetClass: asset.assetClass,
			rfType: null,
			indexer: null,
			maturityDate: null,
			isOpen,
			isEstimated: false,
			totalInvested: pos.ledger.totalInvested,
			remainingCostBasis: pos.ledger.remainingCostBasis,
			totalCouponsNet: pos.ledger.totalDividendsNet.plus(pos.ledger.totalJcpNet),
			totalAmortizationsNet: pos.ledger.totalAmortizationsNet,
			totalSalesNet: pos.ledger.totalSalesNet,
			totalCashReceivedNet: pos.ledger.totalCashReceivedNet,
			curveGrossValue: pos.currentGrossValue,
			curveEstimatedIr: pos.estimatedIr,
			curveNetValue: pos.currentNetValue,
			market: pos.hasMarketValuation
				? {
						grossValue: pos.currentGrossValue,
						estimatedIr: pos.estimatedIr,
						netValue: pos.currentNetValue
					}
				: null,
			transactions: assetTxs
		},
		openEntry: isOpen
			? {
					curveGross: pos.currentGrossValue,
					row: {
						id: asset.id,
						name: asset.name,
						ticker: asset.ticker,
						brokerName,
						assetClass: asset.assetClass,
						rfType: null,
						indexer: null,
						rateFormatted: null,
						maturityDate: null,
						remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
						curveGross: pos.currentGrossValue.toFixed(),
						curveGrossFormatted: formatBRL(pos.currentGrossValue),
						curveNetFormatted: formatBRL(pos.currentNetValue),
						marketGross: pos.hasMarketValuation ? pos.currentGrossValue.toFixed() : null,
						marketGrossFormatted: pos.hasMarketValuation ? formatBRL(pos.currentGrossValue) : null,
						marketNetFormatted: pos.hasMarketValuation ? formatBRL(pos.currentNetValue) : null,
						totalReturnCurve: pos.totalReturnGross.toFixed(),
						totalReturnCurveFormatted: formatBRL(pos.totalReturnGross),
						totalReturnCurveSign: decimalSign(pos.totalReturnGross),
						totalReturnPercentCurveFormatted: pos.totalReturnPercentGross
							? formatPercent(pos.totalReturnPercentGross)
							: null,
						netTotalReturnCurveFormatted: formatBRL(pos.totalReturnNet),
						isEstimated: false,
						hasMarketValuation: pos.hasMarketValuation
					}
				}
			: null
	};
}

/**
 * Group rows by `assetId` into a Map for O(1) lookup.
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

/**
 * Serialize a pure ConsolidatedPortfolioSummary into display-ready strings for SvelteKit.
 */
function serializeDashboardSummary(
	summary: ConsolidatedPortfolioSummary,
	openPositions: SerializedDashboardPosition[],
	evaluationErrors: Array<{ assetId: number; assetName: string; error: string }>
): SerializedDashboardSummary {
	return {
		asOfDate: summary.asOfDate,
		totalAssetCount: summary.totalAssetCount,
		openPositionCount: summary.openPositionCount,
		estimatedPositionCount: summary.estimatedPositionCount,
		totalInvestedFormatted: formatBRL(summary.totalInvested),
		remainingCostBasisFormatted: formatBRL(summary.remainingCostBasis),
		totalCouponsNetFormatted: formatBRL(summary.totalCouponsNet),
		totalAmortizationsNetFormatted: formatBRL(summary.totalAmortizationsNet),
		totalSalesNetFormatted: formatBRL(summary.totalSalesNet),
		hasSalesNet: summary.totalSalesNet.gt(ZERO),
		totalCashReceivedNetFormatted: formatBRL(summary.totalCashReceivedNet),
		curveGrossFormatted: formatBRL(summary.curveGrossValue),
		curveEstimatedIrFormatted: formatBRL(summary.curveEstimatedIr),
		curveNetFormatted: formatBRL(summary.curveNetValue),
		unrealizedGainCurveFormatted: formatBRL(summary.unrealizedGainCurve),
		unrealizedGainCurveSign: decimalSign(summary.unrealizedGainCurve),
		totalReturnCurveGrossFormatted: formatBRL(summary.totalReturnCurveGross),
		totalReturnCurveGrossSign: decimalSign(summary.totalReturnCurveGross),
		totalReturnCurvePercentGrossFormatted: summary.totalReturnCurvePercentGross
			? formatPercent(summary.totalReturnCurvePercentGross)
			: null,
		totalReturnCurveNetFormatted: formatBRL(summary.totalReturnCurveNet),
		totalReturnCurveNetSign: decimalSign(summary.totalReturnCurveNet),
		totalReturnCurvePercentNetFormatted: summary.totalReturnCurvePercentNet
			? formatPercent(summary.totalReturnCurvePercentNet)
			: null,
		xirrCurveGrossFormatted: summary.xirrCurveGross ? formatPercent(summary.xirrCurveGross) : null,
		xirrCurveGrossSign: summary.xirrCurveGross ? decimalSign(summary.xirrCurveGross) : null,
		xirrCurveNetFormatted: summary.xirrCurveNet ? formatPercent(summary.xirrCurveNet) : null,
		xirrCurveNetSign: summary.xirrCurveNet ? decimalSign(summary.xirrCurveNet) : null,
		market: summary.market ? serializeDashboardMarket(summary.market) : null,
		safety: {
			protectedShareFormatted: summary.safety.protectedShare
				? formatPercent(summary.safety.protectedShare, 1)
				: null,
			protectedGrossFormatted: formatBRL(summary.safety.protectedGrossValue),
			unprotectedGrossFormatted: formatBRL(summary.safety.unprotectedGrossValue),
			protectedAssetCount: summary.safety.protectedAssetCount,
			unprotectedAssetCount: summary.safety.unprotectedAssetCount
		},
		byAssetClass: serializeSlices(summary.byAssetClass, ASSET_CLASS_LABELS),
		byIndexer: serializeSlices(summary.byIndexer, INDEXER_LABELS),
		byMaturity: serializeSlices(summary.byMaturity, MATURITY_BUCKET_LABELS),
		openPositions,
		evaluationErrors
	};
}

/**
 * Serialize consolidated Mark-to-Market metrics.
 */
function serializeDashboardMarket(market: ConsolidatedMarketSummary): SerializedDashboardMarket {
	return {
		grossFormatted: formatBRL(market.grossValue),
		estimatedIrFormatted: formatBRL(market.estimatedIr),
		netFormatted: formatBRL(market.netValue),
		deltaVsCurveGrossFormatted: formatBRL(market.deltaVsCurveGross),
		deltaVsCurveGrossSign: decimalSign(market.deltaVsCurveGross),
		deltaPercentVsCurveFormatted: market.deltaPercentVsCurve
			? formatPercent(market.deltaPercentVsCurve)
			: null,
		deltaVsCurveNetFormatted: formatBRL(market.deltaVsCurveNet),
		deltaVsCurveNetSign: decimalSign(market.deltaVsCurveNet),
		unrealizedGainFormatted: formatBRL(market.unrealizedGain),
		unrealizedGainSign: decimalSign(market.unrealizedGain),
		totalReturnGrossFormatted: formatBRL(market.totalReturnGross),
		totalReturnGrossSign: decimalSign(market.totalReturnGross),
		totalReturnPercentGrossFormatted: market.totalReturnPercentGross
			? formatPercent(market.totalReturnPercentGross)
			: null,
		totalReturnNetFormatted: formatBRL(market.totalReturnNet),
		totalReturnNetSign: decimalSign(market.totalReturnNet),
		totalReturnPercentNetFormatted: market.totalReturnPercentNet
			? formatPercent(market.totalReturnPercentNet)
			: null,
		xirrGrossFormatted: market.xirrGross ? formatPercent(market.xirrGross) : null,
		xirrGrossSign: market.xirrGross ? decimalSign(market.xirrGross) : null,
		xirrNetFormatted: market.xirrNet ? formatPercent(market.xirrNet) : null,
		xirrNetSign: market.xirrNet ? decimalSign(market.xirrNet) : null,
		markedToMarketCount: market.markedToMarketCount,
		openPositionCount: market.openPositionCount
	};
}

/**
 * Serialize allocation slices with human-readable labels and display-boundary bar widths.
 */
function serializeSlices<K extends string>(
	slices: ReadonlyArray<AllocationSlice<K>>,
	labels: Record<K, string>
): SerializedAllocationSlice[] {
	return slices.map((slice) => ({
		key: slice.key,
		label: labels[slice.key],
		grossValueFormatted: formatBRL(slice.grossValue),
		netValueFormatted: formatBRL(slice.netValue),
		sharePercentFormatted: formatPercent(slice.share, 1),
		sharePercentNumber: slice.share.times(HUNDRED).toDecimalPlaces(2).toNumber(),
		assetCount: slice.assetCount
	}));
}
