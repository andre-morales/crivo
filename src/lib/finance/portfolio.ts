/**
 * Consolidated portfolio aggregation engine.
 *
 * Combines evaluated per-asset snapshots (open and closed) into portfolio-wide
 * Curva vs. Mercado, Bruto vs. Líquido, consolidated XIRR, and allocation breakdowns
 * by asset class, indexer, and maturity bucket.
 */
import type Decimal from 'decimal.js';
import type { AssetClass, Indexer, RfType } from '#lib/server/db/schema';
import { calendarDaysBetween } from '#lib/utils/date';
import { sum, ZERO } from './decimal';
import { isProtectedAsset, MATURITY_BUCKETS, type MaturityBucket } from './labels';
import type { LedgerTransaction } from './ledger/core';
import { buildLedgerCashFlows, calculateXirr, type CashFlow } from './xirr';

export interface PortfolioAssetSnapshot {
	assetId: number;
	assetClass: AssetClass;
	rfType: RfType | null;
	indexer: Indexer | null;
	maturityDate: string | null;
	isOpen: boolean;
	isEstimated: boolean;
	totalInvested: Decimal;
	remainingCostBasis: Decimal;
	totalCouponsNet: Decimal;
	totalAmortizationsNet: Decimal;
	totalSalesNet: Decimal;
	totalCashReceivedNet: Decimal;
	curveGrossValue: Decimal;
	curveEstimatedIr: Decimal;
	curveNetValue: Decimal;
	market: {
		grossValue: Decimal;
		estimatedIr: Decimal;
		netValue: Decimal;
	} | null;
	transactions: readonly LedgerTransaction[];
}

export interface AllocationSlice<K extends string = string> {
	key: K;
	grossValue: Decimal;
	netValue: Decimal;
	share: Decimal;
	assetCount: number;
}

export interface ConsolidatedMarketSummary {
	grossValue: Decimal;
	estimatedIr: Decimal;
	netValue: Decimal;
	deltaVsCurveGross: Decimal;
	deltaPercentVsCurve: Decimal | null;
	deltaVsCurveNet: Decimal;
	unrealizedGain: Decimal;
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
	xirrGross: Decimal | null;
	xirrNet: Decimal | null;
	markedToMarketCount: number;
	openPositionCount: number;
}

export interface PortfolioSafetySummary {
	protectedGrossValue: Decimal;
	unprotectedGrossValue: Decimal;
	protectedShare: Decimal | null;
	protectedAssetCount: number;
	unprotectedAssetCount: number;
}

export interface ConsolidatedPortfolioSummary {
	asOfDate: string;
	totalAssetCount: number;
	openPositionCount: number;
	estimatedPositionCount: number;
	totalInvested: Decimal;
	remainingCostBasis: Decimal;
	totalCouponsNet: Decimal;
	totalAmortizationsNet: Decimal;
	totalSalesNet: Decimal;
	totalCashReceivedNet: Decimal;
	curveGrossValue: Decimal;
	curveEstimatedIr: Decimal;
	curveNetValue: Decimal;
	unrealizedGainCurve: Decimal;
	totalReturnCurveGross: Decimal;
	totalReturnCurvePercentGross: Decimal | null;
	totalReturnCurveNet: Decimal;
	totalReturnCurvePercentNet: Decimal | null;
	xirrCurveGross: Decimal | null;
	xirrCurveNet: Decimal | null;
	market: ConsolidatedMarketSummary | null;
	safety: PortfolioSafetySummary;
	byAssetClass: Array<AllocationSlice<AssetClass>>;
	byIndexer: Array<AllocationSlice<Indexer>>;
	byMaturity: Array<AllocationSlice<MaturityBucket>>;
}

/**
 * Aggregate all evaluated asset snapshots into a consolidated portfolio summary
 * as of `asOfDate`.
 */
export function aggregatePortfolio(
	positions: readonly PortfolioAssetSnapshot[],
	asOfDate: string
): ConsolidatedPortfolioSummary {
	const openPositions = positions.filter((pos) => pos.isOpen);
	const estimatedPositionCount = openPositions.filter((pos) => pos.isEstimated).length;

	const totalInvested = sum(positions.map((pos) => pos.totalInvested));
	const remainingCostBasis = sum(positions.map((pos) => pos.remainingCostBasis));
	const totalCouponsNet = sum(positions.map((pos) => pos.totalCouponsNet));
	const totalAmortizationsNet = sum(positions.map((pos) => pos.totalAmortizationsNet));
	const totalSalesNet = sum(positions.map((pos) => pos.totalSalesNet));
	const totalCashReceivedNet = sum(positions.map((pos) => pos.totalCashReceivedNet));

	const curveGrossValue = sum(positions.map((pos) => pos.curveGrossValue));
	const curveEstimatedIr = sum(positions.map((pos) => pos.curveEstimatedIr));
	const curveNetValue = sum(positions.map((pos) => pos.curveNetValue));
	const unrealizedGainCurve = curveGrossValue.minus(remainingCostBasis);

	const returnedCash = totalCashReceivedNet.plus(totalSalesNet);
	const totalReturnCurveGross = curveGrossValue.plus(returnedCash).minus(totalInvested);
	const totalReturnCurveNet = curveNetValue.plus(returnedCash).minus(totalInvested);

	const historicalFlows = collectHistoricalCashFlows(positions, asOfDate);
	const { xirrGross: xirrCurveGross, xirrNet: xirrCurveNet } = computePortfolioXirr(
		historicalFlows,
		asOfDate,
		curveGrossValue,
		curveNetValue,
		curveEstimatedIr
	);

	const market = buildConsolidatedMarket({
		openPositions,
		remainingCostBasis,
		totalInvested,
		returnedCash,
		curveGrossValue,
		curveNetValue,
		historicalFlows,
		asOfDate
	});

	const positiveOpenPositions = openPositions.filter((pos) => pos.curveGrossValue.gt(ZERO));
	const safety = buildSafetySummary(positiveOpenPositions);
	const byAssetClass = buildGroupedSlices(positiveOpenPositions, (pos) => pos.assetClass);
	const byIndexer = buildGroupedSlices(
		positiveOpenPositions.filter((pos): pos is PortfolioAssetSnapshot & { indexer: Indexer } =>
			Boolean(pos.indexer)
		),
		(pos) => pos.indexer
	);
	const byMaturity = buildMaturitySlices(
		positiveOpenPositions.filter((pos) => pos.assetClass === 'RENDA_FIXA'),
		asOfDate
	);

	return {
		asOfDate,
		totalAssetCount: positions.length,
		openPositionCount: openPositions.length,
		estimatedPositionCount,
		totalInvested,
		remainingCostBasis,
		totalCouponsNet,
		totalAmortizationsNet,
		totalSalesNet,
		totalCashReceivedNet,
		curveGrossValue,
		curveEstimatedIr,
		curveNetValue,
		unrealizedGainCurve,
		totalReturnCurveGross,
		totalReturnCurvePercentGross: totalInvested.gt(ZERO)
			? totalReturnCurveGross.div(totalInvested)
			: null,
		totalReturnCurveNet,
		totalReturnCurvePercentNet: totalInvested.gt(ZERO)
			? totalReturnCurveNet.div(totalInvested)
			: null,
		xirrCurveGross,
		xirrCurveNet,
		market,
		safety,
		byAssetClass,
		byIndexer,
		byMaturity
	};
}

/**
 * Aggregate open portfolio value into protected (Tesouro/CDB/LCI/LCA) vs. unprotected
 * instruments.
 */
function buildSafetySummary(
	openPositions: readonly PortfolioAssetSnapshot[]
): PortfolioSafetySummary {
	let protectedGrossValue = ZERO;
	let unprotectedGrossValue = ZERO;
	let protectedAssetCount = 0;
	let unprotectedAssetCount = 0;

	for (const pos of openPositions) {
		if (isProtectedAsset(pos.assetClass, pos.rfType)) {
			protectedGrossValue = protectedGrossValue.plus(pos.curveGrossValue);
			protectedAssetCount += 1;
		} else {
			unprotectedGrossValue = unprotectedGrossValue.plus(pos.curveGrossValue);
			unprotectedAssetCount += 1;
		}
	}

	const totalGross = protectedGrossValue.plus(unprotectedGrossValue);
	return {
		protectedGrossValue,
		unprotectedGrossValue,
		protectedShare: totalGross.gt(ZERO) ? protectedGrossValue.div(totalGross) : null,
		protectedAssetCount,
		unprotectedAssetCount
	};
}

/**
 * Build the consolidated Mark-to-Market summary.
 * Unmarked open assets fall back to their Curve values so partial market coverage
 * produces an accurate portfolio-wide delta without artificial drops.
 */
function buildConsolidatedMarket(params: {
	openPositions: readonly PortfolioAssetSnapshot[];
	remainingCostBasis: Decimal;
	totalInvested: Decimal;
	returnedCash: Decimal;
	curveGrossValue: Decimal;
	curveNetValue: Decimal;
	historicalFlows: readonly CashFlow[];
	asOfDate: string;
}): ConsolidatedMarketSummary | null {
	const {
		openPositions,
		remainingCostBasis,
		totalInvested,
		returnedCash,
		curveGrossValue,
		curveNetValue,
		historicalFlows,
		asOfDate
	} = params;

	const markedToMarketCount = openPositions.filter((pos) => pos.market !== null).length;
	if (markedToMarketCount === 0) return null;

	let grossValue = ZERO;
	let estimatedIr = ZERO;
	let netValue = ZERO;
	for (const pos of openPositions) {
		if (pos.market) {
			grossValue = grossValue.plus(pos.market.grossValue);
			estimatedIr = estimatedIr.plus(pos.market.estimatedIr);
			netValue = netValue.plus(pos.market.netValue);
		} else {
			grossValue = grossValue.plus(pos.curveGrossValue);
			estimatedIr = estimatedIr.plus(pos.curveEstimatedIr);
			netValue = netValue.plus(pos.curveNetValue);
		}
	}

	const deltaVsCurveGross = grossValue.minus(curveGrossValue);
	const deltaPercentVsCurve = curveGrossValue.gt(ZERO)
		? deltaVsCurveGross.div(curveGrossValue)
		: null;
	const totalReturnGross = grossValue.plus(returnedCash).minus(totalInvested);
	const totalReturnNet = netValue.plus(returnedCash).minus(totalInvested);
	const { xirrGross, xirrNet } = computePortfolioXirr(
		historicalFlows,
		asOfDate,
		grossValue,
		netValue,
		estimatedIr
	);

	return {
		grossValue,
		estimatedIr,
		netValue,
		deltaVsCurveGross,
		deltaPercentVsCurve,
		deltaVsCurveNet: netValue.minus(curveNetValue),
		unrealizedGain: grossValue.minus(remainingCostBasis),
		totalReturnGross,
		totalReturnPercentGross: totalInvested.gt(ZERO) ? totalReturnGross.div(totalInvested) : null,
		totalReturnNet,
		totalReturnPercentNet: totalInvested.gt(ZERO) ? totalReturnNet.div(totalInvested) : null,
		xirrGross,
		xirrNet,
		markedToMarketCount,
		openPositionCount: openPositions.length
	};
}

/**
 * Collect historical cash flows across all portfolio assets up to `asOfDate`
 * without appending per-asset terminal values.
 */
function collectHistoricalCashFlows(
	positions: readonly PortfolioAssetSnapshot[],
	asOfDate: string
): CashFlow[] {
	const flows: CashFlow[] = [];
	for (const pos of positions) {
		flows.push(...buildLedgerCashFlows(pos.transactions, asOfDate));
	}
	return flows;
}

/**
 * Compute consolidated gross and net XIRR by appending the portfolio terminal
 * value on `asOfDate` to the pooled historical cash flows.
 */
function computePortfolioXirr(
	historicalFlows: readonly CashFlow[],
	asOfDate: string,
	grossTerminal: Decimal,
	netTerminal: Decimal,
	estimatedIr: Decimal
): { xirrGross: Decimal | null; xirrNet: Decimal | null } {
	const grossFlows = grossTerminal.gt(ZERO)
		? [...historicalFlows, { date: asOfDate, amount: grossTerminal }]
		: historicalFlows;
	const xirrGross = calculateXirr(grossFlows);

	if (estimatedIr.isZero()) {
		return { xirrGross, xirrNet: xirrGross };
	}

	const netFlows = netTerminal.gt(ZERO)
		? [...historicalFlows, { date: asOfDate, amount: netTerminal }]
		: historicalFlows;
	return { xirrGross, xirrNet: calculateXirr(netFlows) };
}

interface AllocationBucket {
	grossValue: Decimal;
	netValue: Decimal;
	assetCount: number;
}

/**
 * Group open positions by a key selector and return allocation slices sorted
 * descending by gross value.
 */
function buildGroupedSlices<T extends PortfolioAssetSnapshot, K extends string>(
	positions: readonly T[],
	keyFn: (pos: T) => K
): Array<AllocationSlice<K>> {
	const { buckets, totalGross } = accumulateBuckets(positions, keyFn);
	if (totalGross.lte(ZERO)) return [];

	return [...buckets.entries()]
		.map(([key, bucket]) => toAllocationSlice(key, bucket, totalGross))
		.sort((a, b) => b.grossValue.comparedTo(a.grossValue));
}

/**
 * Group open Renda Fixa positions by maturity horizon relative to `asOfDate`,
 * preserving chronological bucket order.
 */
function buildMaturitySlices(
	positions: readonly PortfolioAssetSnapshot[],
	asOfDate: string
): Array<AllocationSlice<MaturityBucket>> {
	const { buckets, totalGross } = accumulateBuckets(positions, (pos) =>
		classifyMaturityBucket(pos.maturityDate, asOfDate)
	);
	if (totalGross.lte(ZERO)) return [];

	const slices: Array<AllocationSlice<MaturityBucket>> = [];
	for (const bucketKey of MATURITY_BUCKETS) {
		const entry = buckets.get(bucketKey);
		if (!entry) continue;
		slices.push(toAllocationSlice(bucketKey, entry, totalGross));
	}
	return slices;
}

/**
 * Accumulate gross/net values and asset counts into a keyed map and compute
 * the total gross value across all buckets.
 */
function accumulateBuckets<T extends PortfolioAssetSnapshot, K extends string>(
	positions: readonly T[],
	keyFn: (pos: T) => K
): { buckets: Map<K, AllocationBucket>; totalGross: Decimal } {
	const buckets = new Map<K, AllocationBucket>();

	for (const pos of positions) {
		const key = keyFn(pos);
		const existing = buckets.get(key);
		if (existing) {
			existing.grossValue = existing.grossValue.plus(pos.curveGrossValue);
			existing.netValue = existing.netValue.plus(pos.curveNetValue);
			existing.assetCount += 1;
		} else {
			buckets.set(key, {
				grossValue: pos.curveGrossValue,
				netValue: pos.curveNetValue,
				assetCount: 1
			});
		}
	}

	const totalGross = sum([...buckets.values()].map((b) => b.grossValue));
	return { buckets, totalGross };
}

/**
 * Convert an accumulated bucket into a normalized `AllocationSlice`.
 */
function toAllocationSlice<K extends string>(
	key: K,
	bucket: AllocationBucket,
	totalGross: Decimal
): AllocationSlice<K> {
	return {
		key,
		grossValue: bucket.grossValue,
		netValue: bucket.netValue,
		share: bucket.grossValue.div(totalGross),
		assetCount: bucket.assetCount
	};
}

/**
 * Classify a maturity date into a standardized horizon bucket relative to `asOfDate`.
 */
function classifyMaturityBucket(maturityDate: string | null, asOfDate: string): MaturityBucket {
	if (!maturityDate) return 'NO_MATURITY';
	const days = calendarDaysBetween(asOfDate, maturityDate);
	if (days <= 0) return 'OVERDUE';
	if (days <= 365) return 'UP_TO_1Y';
	if (days <= 1095) return '1Y_TO_3Y';
	if (days <= 1825) return '3Y_TO_5Y';
	return 'OVER_5Y';
}
