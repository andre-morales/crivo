/**
 * Unified multi-class portfolio asset listing and detail services covering
 * Renda Fixa, FIIs, ETFs, Fundos, and Ações.
 */
import { asc, desc, eq } from 'drizzle-orm';
import { formatBRL, formatPercent, formatPU } from '#lib/finance/decimal';
import { formatIndexerRate, resolveAnniversaryConfig } from '#lib/finance/labels';
import { evaluateFixedIncomePosition } from '#lib/finance/fixed-income/position';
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
	fixedIncomeTerms,
	type Indexer,
	marketValuations,
	type RfType,
	type TaxRegime,
	transactions
} from '#lib/server/db/schema';
import {
	decimalSign,
	type FixedIncomeAssetDetail,
	formatQuantity,
	getFixedIncomeAssetDetail,
	loadMarketDataContext,
	type SerializedTransactionRow,
	type SerializedValuationRow,
	serializeTransactionRow
} from '#lib/server/portfolio/fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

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
	rateFormatted: string | null;
	maturityDate: string | null;
	openQuantity: string;
	remainingCostBasis: string | null;
	remainingCostBasisFormatted: string;
	currentValue: string | null;
	currentValueFormatted: string;
	netCurrentValueFormatted: string;
	marketValue: string | null;
	marketValueFormatted: string | null;
	netMarketValueFormatted: string | null;
	totalReturn: string | null;
	totalReturnFormatted: string;
	totalReturnSign: number;
	totalReturnPercentFormatted: string | null;
	netTotalReturnFormatted: string;
	isEstimated: boolean;
	priceSource: PriceSource | 'CURVE';
	evaluationError: string | null;
}

export interface SerializedVariablePosition {
	asOfDate: string;
	openQuantity: string;
	averageCostFormatted: string;
	totalInvestedFormatted: string;
	remainingCostBasisFormatted: string;
	totalDividendsNetFormatted: string;
	totalJcpNetFormatted: string;
	totalAmortizationsNetFormatted: string;
	totalSalesNetFormatted: string;
	totalCashReceivedNetFormatted: string;
	totalTaxPaidFormatted: string;
	totalFeesFormatted: string;
	priceSource: PriceSource;
	hasMarketValuation: boolean;
	quoteDate: string | null;
	currentUnitPriceFormatted: string | null;
	currentGrossValueFormatted: string;
	unrealizedGainFormatted: string;
	unrealizedGainSign: number;
	unrealizedGainPercentFormatted: string | null;
	irRateFormatted: string;
	estimatedIrFormatted: string;
	currentNetValueFormatted: string;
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
}

export interface SerializedFundLot {
	txId: number;
	date: string;
	quantity: string;
	costBasisFormatted: string;
	unitCostFormatted: string;
	taxAlreadyPaidFormatted: string;
	daysHeld: number;
	irRateFormatted: string;
	currentValueFormatted: string;
	unrealizedGainFormatted: string;
	unrealizedGainSign: number;
	estimatedIrFormatted: string;
	netValueFormatted: string;
}

export interface SerializedFundPosition extends SerializedVariablePosition {
	totalTaxAlreadyPaidFormatted: string;
	lots: SerializedFundLot[];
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
			transactions: SerializedTransactionRow[];
			valuations: SerializedValuationRow[];
	  }
	| {
			kind: 'FUNDO';
			asset: NonRfAssetHeader;
			position: SerializedFundPosition | null;
			evaluationError: string | null;
			transactions: SerializedTransactionRow[];
			valuations: SerializedValuationRow[];
	  };

/**
 * List all portfolio assets across every class with evaluated position metrics.
 */
export function listAllAssets(db: CrivoDb, asOfDate = getTodayIsoDate()): PortfolioAssetListItem[] {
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
	const allTxs = db.select().from(transactions).all();
	const allVals = db.select().from(marketValuations).all();

	const txsByAsset = groupByAssetId(allTxs);
	const valsByAsset = groupByAssetId(allVals);

	return rows.map(({ asset, terms }) => {
		const assetTxs = txsByAsset.get(asset.id) ?? [];
		const assetVals = valsByAsset.get(asset.id) ?? [];
		const brokerName = asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null;

		try {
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
					indexer: terms.indexer,
					rateFormatted: formatIndexerRate(terms.indexer, terms.rate),
					maturityDate: terms.maturityDate,
					openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
					remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
					remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
					currentValue: pos.curve.totalCurveValue.toFixed(),
					currentValueFormatted: formatBRL(pos.curve.totalCurveValue),
					netCurrentValueFormatted: formatBRL(pos.netCurveValue),
					marketValue: pos.market ? pos.market.totalValue.toFixed() : null,
					marketValueFormatted: pos.market ? formatBRL(pos.market.totalValue) : null,
					netMarketValueFormatted: pos.market ? formatBRL(pos.market.netValue) : null,
					totalReturn: pos.totalReturnCurve.toFixed(),
					totalReturnFormatted: formatBRL(pos.totalReturnCurve),
					totalReturnSign: decimalSign(pos.totalReturnCurve),
					totalReturnPercentFormatted: pos.totalReturnPercentCurve
						? formatPercent(pos.totalReturnPercentCurve)
						: null,
					netTotalReturnFormatted: formatBRL(pos.netTotalReturnCurve),
					isEstimated: pos.curve.isEstimated,
					priceSource: 'CURVE',
					evaluationError: null
				};
			}

			if (asset.assetClass === 'FUNDO') {
				const pos = evaluateFundPosition({
					taxRegime: asset.taxRegime,
					transactions: assetTxs,
					marketValuations: assetVals,
					asOfDate
				});
				return buildNonRfListItem(asset, brokerName, pos);
			}

			const pos = evaluateVariableIncomePosition({
				taxRegime: asset.taxRegime,
				transactions: assetTxs,
				marketValuations: assetVals,
				asOfDate
			});
			return buildNonRfListItem(asset, brokerName, pos);
		} catch (err) {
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
				rateFormatted: terms ? formatIndexerRate(terms.indexer, terms.rate) : null,
				maturityDate: terms?.maturityDate ?? null,
				openQuantity: '0',
				remainingCostBasis: null,
				remainingCostBasisFormatted: '—',
				currentValue: null,
				currentValueFormatted: '—',
				netCurrentValueFormatted: '—',
				marketValue: null,
				marketValueFormatted: null,
				netMarketValueFormatted: null,
				totalReturn: null,
				totalReturnFormatted: '—',
				totalReturnSign: 0,
				totalReturnPercentFormatted: null,
				netTotalReturnFormatted: '—',
				isEstimated: false,
				priceSource: asset.assetClass === 'RENDA_FIXA' ? 'CURVE' : 'CLOSED',
				evaluationError: err instanceof Error ? err.message : 'Erro ao calcular posição.'
			};
		}
	});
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
	const serializedTxs = assetTxs.map((tx) =>
		serializeTransactionRow(tx, null, assetRow.name, assetRow.assetClass)
	);
	const serializedVals = assetVals.map((val) => ({
		id: val.id,
		date: val.date,
		unitPriceFormatted: formatPU(val.unitPrice),
		source: val.source,
		notes: val.notes
	}));

	if (assetRow.assetClass === 'FUNDO') {
		let position: SerializedFundPosition | null = null;
		let evaluationError: string | null = null;
		try {
			const evaluated = evaluateFundPosition({
				taxRegime: assetRow.taxRegime,
				transactions: assetTxs,
				marketValuations: assetVals,
				asOfDate
			});
			position = serializeFundPosition(evaluated);
		} catch (err) {
			evaluationError = err instanceof Error ? err.message : 'Erro ao avaliar fundo.';
		}
		return {
			kind: 'FUNDO',
			asset: header,
			position,
			evaluationError,
			transactions: serializedTxs,
			valuations: serializedVals
		};
	}

	let position: SerializedVariablePosition | null = null;
	let evaluationError: string | null = null;
	try {
		const evaluated = evaluateVariableIncomePosition({
			taxRegime: assetRow.taxRegime,
			transactions: assetTxs,
			marketValuations: assetVals,
			asOfDate
		});
		position = serializeVariablePosition(evaluated);
	} catch (err) {
		evaluationError = err instanceof Error ? err.message : 'Erro ao avaliar posição.';
	}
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

/**
 * Build a unified list item from a Variable Income or Fund position summary.
 */
function buildNonRfListItem(
	asset: typeof assets.$inferSelect,
	brokerName: string | null,
	pos: VariableIncomePositionSummary | FundPositionSummary
): PortfolioAssetListItem {
	return {
		id: asset.id,
		name: asset.name,
		ticker: asset.ticker,
		brokerId: asset.brokerId ?? null,
		brokerName,
		assetClass: asset.assetClass,
		rfType: null,
		taxRegime: asset.taxRegime,
		issuer: asset.issuer,
		indexer: null,
		rateFormatted: null,
		maturityDate: null,
		openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
		remainingCostBasis: pos.ledger.remainingCostBasis.toFixed(),
		remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
		currentValue: pos.currentGrossValue.toFixed(),
		currentValueFormatted: formatBRL(pos.currentGrossValue),
		netCurrentValueFormatted: formatBRL(pos.currentNetValue),
		marketValue: pos.hasMarketValuation ? pos.currentGrossValue.toFixed() : null,
		marketValueFormatted: pos.hasMarketValuation ? formatBRL(pos.currentGrossValue) : null,
		netMarketValueFormatted: pos.hasMarketValuation ? formatBRL(pos.currentNetValue) : null,
		totalReturn: pos.totalReturnGross.toFixed(),
		totalReturnFormatted: formatBRL(pos.totalReturnGross),
		totalReturnSign: decimalSign(pos.totalReturnGross),
		totalReturnPercentFormatted: pos.totalReturnPercentGross
			? formatPercent(pos.totalReturnPercentGross)
			: null,
		netTotalReturnFormatted: formatBRL(pos.totalReturnNet),
		isEstimated: false,
		priceSource: pos.priceSource,
		evaluationError: null
	};
}

/**
 * Serialize a pure VariableIncomePositionSummary into display-ready strings.
 */
function serializeVariablePosition(pos: VariableIncomePositionSummary): SerializedVariablePosition {
	return {
		asOfDate: pos.asOfDate,
		openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
		averageCostFormatted: formatPU(pos.ledger.averageCost, 4),
		totalInvestedFormatted: formatBRL(pos.ledger.totalInvested),
		remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
		totalDividendsNetFormatted: formatBRL(pos.ledger.totalDividendsNet),
		totalJcpNetFormatted: formatBRL(pos.ledger.totalJcpNet),
		totalAmortizationsNetFormatted: formatBRL(pos.ledger.totalAmortizationsNet),
		totalSalesNetFormatted: formatBRL(pos.ledger.totalSalesNet),
		totalCashReceivedNetFormatted: formatBRL(pos.ledger.totalCashReceivedNet),
		totalTaxPaidFormatted: formatBRL(pos.ledger.totalTaxPaid),
		totalFeesFormatted: formatBRL(pos.ledger.totalFees),
		priceSource: pos.priceSource,
		hasMarketValuation: pos.hasMarketValuation,
		quoteDate: pos.quoteDate,
		currentUnitPriceFormatted: pos.currentUnitPrice ? formatPU(pos.currentUnitPrice, 4) : null,
		currentGrossValueFormatted: formatBRL(pos.currentGrossValue),
		unrealizedGainFormatted: formatBRL(pos.unrealizedGain),
		unrealizedGainSign: decimalSign(pos.unrealizedGain),
		unrealizedGainPercentFormatted: pos.unrealizedGainPercent
			? formatPercent(pos.unrealizedGainPercent)
			: null,
		irRateFormatted: formatPercent(pos.irRate, 1),
		estimatedIrFormatted: formatBRL(pos.estimatedIr),
		currentNetValueFormatted: formatBRL(pos.currentNetValue),
		totalReturnGrossFormatted: formatBRL(pos.totalReturnGross),
		totalReturnGrossSign: decimalSign(pos.totalReturnGross),
		totalReturnPercentGrossFormatted: pos.totalReturnPercentGross
			? formatPercent(pos.totalReturnPercentGross)
			: null,
		totalReturnNetFormatted: formatBRL(pos.totalReturnNet),
		totalReturnNetSign: decimalSign(pos.totalReturnNet),
		totalReturnPercentNetFormatted: pos.totalReturnPercentNet
			? formatPercent(pos.totalReturnPercentNet)
			: null,
		xirrGrossFormatted: pos.xirrGross ? formatPercent(pos.xirrGross) : null,
		xirrGrossSign: pos.xirrGross ? decimalSign(pos.xirrGross) : null,
		xirrNetFormatted: pos.xirrNet ? formatPercent(pos.xirrNet) : null,
		xirrNetSign: pos.xirrNet ? decimalSign(pos.xirrNet) : null
	};
}

/**
 * Serialize a pure FundPositionSummary into display-ready strings with per-lot IR details.
 */
function serializeFundPosition(pos: FundPositionSummary): SerializedFundPosition {
	const avgCost = pos.ledger.openQuantity.gt(0)
		? pos.ledger.remainingCostBasis.div(pos.ledger.openQuantity)
		: pos.ledger.remainingCostBasis;

	return {
		asOfDate: pos.asOfDate,
		openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
		averageCostFormatted: formatPU(avgCost, 4),
		totalInvestedFormatted: formatBRL(pos.ledger.totalInvested),
		remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
		totalDividendsNetFormatted: formatBRL(pos.ledger.totalDividendsNet),
		totalJcpNetFormatted: formatBRL(pos.ledger.totalJcpNet),
		totalAmortizationsNetFormatted: formatBRL(pos.ledger.totalAmortizationsNet),
		totalSalesNetFormatted: formatBRL(pos.ledger.totalSalesNet),
		totalCashReceivedNetFormatted: formatBRL(pos.ledger.totalCashReceivedNet),
		totalTaxPaidFormatted: formatBRL(pos.ledger.totalTaxPaid),
		totalFeesFormatted: formatBRL(pos.ledger.totalFees),
		priceSource: pos.priceSource,
		hasMarketValuation: pos.hasMarketValuation,
		quoteDate: pos.quoteDate,
		currentUnitPriceFormatted: pos.currentUnitPrice ? formatPU(pos.currentUnitPrice, 6) : null,
		currentGrossValueFormatted: formatBRL(pos.currentGrossValue),
		unrealizedGainFormatted: formatBRL(pos.unrealizedGain),
		unrealizedGainSign: decimalSign(pos.unrealizedGain),
		unrealizedGainPercentFormatted: pos.unrealizedGainPercent
			? formatPercent(pos.unrealizedGainPercent)
			: null,
		irRateFormatted: pos.lots.length === 1 ? formatPercent(pos.lots[0].irRate, 1) : 'Por lote',
		estimatedIrFormatted: formatBRL(pos.estimatedIr),
		currentNetValueFormatted: formatBRL(pos.currentNetValue),
		totalReturnGrossFormatted: formatBRL(pos.totalReturnGross),
		totalReturnGrossSign: decimalSign(pos.totalReturnGross),
		totalReturnPercentGrossFormatted: pos.totalReturnPercentGross
			? formatPercent(pos.totalReturnPercentGross)
			: null,
		totalReturnNetFormatted: formatBRL(pos.totalReturnNet),
		totalReturnNetSign: decimalSign(pos.totalReturnNet),
		totalReturnPercentNetFormatted: pos.totalReturnPercentNet
			? formatPercent(pos.totalReturnPercentNet)
			: null,
		xirrGrossFormatted: pos.xirrGross ? formatPercent(pos.xirrGross) : null,
		xirrGrossSign: pos.xirrGross ? decimalSign(pos.xirrGross) : null,
		xirrNetFormatted: pos.xirrNet ? formatPercent(pos.xirrNet) : null,
		xirrNetSign: pos.xirrNet ? decimalSign(pos.xirrNet) : null,
		totalTaxAlreadyPaidFormatted: formatBRL(pos.totalTaxAlreadyPaid),
		lots: pos.lots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			quantity: formatQuantity(lot.quantity.toFixed(6)),
			costBasisFormatted: formatBRL(lot.costBasis),
			unitCostFormatted: formatPU(lot.unitCost, 6),
			taxAlreadyPaidFormatted: formatBRL(lot.taxAlreadyPaid),
			daysHeld: lot.daysHeld,
			irRateFormatted: formatPercent(lot.irRate, 1),
			currentValueFormatted: formatBRL(lot.currentValue),
			unrealizedGainFormatted: formatBRL(lot.unrealizedGain),
			unrealizedGainSign: decimalSign(lot.unrealizedGain),
			estimatedIrFormatted: formatBRL(lot.estimatedIr),
			netValueFormatted: formatBRL(lot.netValue)
		}))
	};
}
