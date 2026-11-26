/**
 * Server-side consolidated portfolio dashboard service.
 *
 * Evaluates all portfolio assets via the shared loader, aggregates portfolio-wide
 * KPIs and allocation breakdowns, and serializes Decimals into exact decimal strings.
 */
import type Decimal from 'decimal.js';
import { type Serialized, serializeDecimals, ZERO } from '#lib/finance/decimal';
import { ASSET_CLASS_LABELS, INDEXER_LABELS, MATURITY_BUCKET_LABELS } from '#lib/finance/labels';
import {
	aggregatePortfolio,
	type AllocationSlice,
	type ConsolidatedPortfolioSummary,
	type PortfolioAssetSnapshot
} from '#lib/finance/portfolio';
import type { CrivoDb } from '#lib/server/db';
import type { AssetClass, Indexer, RfType } from '#lib/server/db/schema';
import { type EvaluatedAssetResult, evaluatePortfolioAssets } from '#lib/server/portfolio/loader';
import { getTodayIsoDate } from '#lib/utils/date';

export interface SerializedAllocationSlice<K extends string = string> {
	key: K;
	label: string;
	grossValue: string;
	netValue: string;
	share: string;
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
	rate: string | null;
	maturityDate: string | null;
	remainingCostBasis: string;
	curveGross: string;
	curveNet: string;
	marketGross: string | null;
	marketNet: string | null;
	totalReturnCurve: string;
	totalReturnPercentCurve: string | null;
	netTotalReturnCurve: string;
	portfolioShare: string;
	isEstimated: boolean;
	hasMarketValuation: boolean;
}

export interface SerializedDashboardSummary extends Omit<
	Serialized<ConsolidatedPortfolioSummary>,
	'byAssetClass' | 'byIndexer' | 'byMaturity'
> {
	byAssetClass: SerializedAllocationSlice[];
	byIndexer: SerializedAllocationSlice[];
	byMaturity: SerializedAllocationSlice[];
	openPositions: SerializedDashboardPosition[];
	evaluationErrors: Array<{ assetId: number; assetName: string; error: string }>;
}

interface RawOpenPositionEntry {
	curveGross: Decimal;
	row: Omit<SerializedDashboardPosition, 'portfolioShare'>;
}

/**
 * Evaluate all portfolio assets as of `asOfDate` and return consolidated KPIs,
 * allocation breakdowns, and open position summaries for the Dashboard.
 */
export function getPortfolioDashboard(
	db: CrivoDb,
	asOfDate = getTodayIsoDate()
): SerializedDashboardSummary {
	const results = evaluatePortfolioAssets(db, asOfDate);
	const snapshots: PortfolioAssetSnapshot[] = [];
	const openEntries: RawOpenPositionEntry[] = [];
	const evaluationErrors: Array<{ assetId: number; assetName: string; error: string }> = [];

	for (const result of results) {
		if (!result.ok) {
			evaluationErrors.push({
				assetId: result.loaded.asset.id,
				assetName: result.loaded.asset.name,
				error: result.error
			});
			continue;
		}
		const mapped = toDashboardEntry(result);
		snapshots.push(mapped.snapshot);
		if (mapped.openEntry) {
			openEntries.push(mapped.openEntry);
		}
	}

	const summary = aggregatePortfolio(snapshots, asOfDate);
	const openPositions = openEntries
		.sort((a, b) => b.curveGross.comparedTo(a.curveGross))
		.map(({ curveGross, row }) => ({
			...row,
			portfolioShare: summary.curveGrossValue.gt(ZERO)
				? curveGross.div(summary.curveGrossValue).toFixed()
				: '0'
		}));

	const serialized = serializeDecimals(summary);
	return {
		...serialized,
		byAssetClass: labelSlices(summary.byAssetClass, ASSET_CLASS_LABELS),
		byIndexer: labelSlices(summary.byIndexer, INDEXER_LABELS),
		byMaturity: labelSlices(summary.byMaturity, MATURITY_BUCKET_LABELS),
		openPositions,
		evaluationErrors
	};
}

/**
 * Map a successfully evaluated asset result into a portfolio snapshot and optional open-position row.
 */
function toDashboardEntry(result: Extract<EvaluatedAssetResult, { ok: true }>): {
	snapshot: PortfolioAssetSnapshot;
	openEntry: RawOpenPositionEntry | null;
} {
	const { asset, brokerName, transactions: assetTxs } = result.loaded;

	if (result.kind === 'RENDA_FIXA') {
		const { terms, position: pos } = result;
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
							rate: terms.rate,
							maturityDate: terms.maturityDate,
							remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
							curveGross: pos.curve.totalCurveValue.toFixed(),
							curveNet: pos.netCurveValue.toFixed(),
							marketGross: pos.market ? pos.market.totalValue.toFixed() : null,
							marketNet: pos.market ? pos.market.netValue.toFixed() : null,
							totalReturnCurve: pos.totalReturnCurve.toFixed(),
							totalReturnPercentCurve: pos.totalReturnPercentCurve
								? pos.totalReturnPercentCurve.toFixed()
								: null,
							netTotalReturnCurve: pos.netTotalReturnCurve.toFixed(),
							isEstimated: pos.curve.isEstimated,
							hasMarketValuation: pos.market !== null
						}
					}
				: null
		};
	}

	const { position: pos } = result;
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
						rate: null,
						maturityDate: null,
						remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
						curveGross: pos.currentGrossValue.toFixed(),
						curveNet: pos.currentNetValue.toFixed(),
						marketGross: pos.hasMarketValuation ? pos.currentGrossValue.toFixed() : null,
						marketNet: pos.hasMarketValuation ? pos.currentNetValue.toFixed() : null,
						totalReturnCurve: pos.totalReturnGross.toFixed(),
						totalReturnPercentCurve: pos.totalReturnPercentGross
							? pos.totalReturnPercentGross.toFixed()
							: null,
						netTotalReturnCurve: pos.totalReturnNet.toFixed(),
						isEstimated: false,
						hasMarketValuation: pos.hasMarketValuation
					}
				}
			: null
	};
}

/**
 * Attach human-readable labels and serialize allocation slices to exact decimal strings.
 */
function labelSlices<K extends string>(
	slices: ReadonlyArray<AllocationSlice<K>>,
	labels: Record<K, string>
): SerializedAllocationSlice[] {
	return slices.map((slice) => ({
		key: slice.key,
		label: labels[slice.key],
		grossValue: slice.grossValue.toFixed(),
		netValue: slice.netValue.toFixed(),
		share: slice.share.toFixed(),
		assetCount: slice.assetCount
	}));
}
