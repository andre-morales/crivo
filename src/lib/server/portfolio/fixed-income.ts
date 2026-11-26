import { asc, desc, eq } from 'drizzle-orm';
import { getTodayIsoDate, parseIsoDate } from '#lib/utils/date';
import type { IndexRateLookup, ProjectionAssumptionsInput } from '#lib/finance/fixed-income/curve';
import { d, formatBRL, formatPercent, formatPU, HUNDRED, ZERO } from '#lib/finance/decimal';
import {
	formatIndexerRate,
	resolveAnniversaryConfig,
	type ResolvedAnniversaryConfig
} from '#lib/finance/labels';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/fixed-income/position';
import {
	type FixedIncomeProjectionResult,
	projectFixedIncomePosition
} from '#lib/finance/fixed-income/projection';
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
	type RfType,
	type TaxRegime,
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

export interface SerializedEvaluatedLot {
	txId: number;
	date: string;
	quantity: string;
	rateFormatted: string;
	daysHeld: number;
	irRateFormatted: string;
	costBasisFormatted: string;
	unitCostFormatted: string;
	curveValueFormatted: string;
	curveUnitPriceFormatted: string;
	unrealizedGainCurveFormatted: string;
	unrealizedGainCurveSign: number;
	estimatedIrCurveFormatted: string;
	netCurveValueFormatted: string;
	marketValueFormatted: string | null;
	marketDeltaFormatted: string | null;
	marketDeltaSign: number | null;
	estimatedIrMarketFormatted: string | null;
	netMarketValueFormatted: string | null;
}

export interface SerializedPositionSummary {
	asOfDate: string;
	openQuantity: string;
	totalInvestedFormatted: string;
	remainingCostBasisFormatted: string;
	totalCouponsNetFormatted: string;
	totalAmortizationsNetFormatted: string;
	totalSalesNetFormatted: string;
	totalCashReceivedNetFormatted: string;
	totalTaxPaidFormatted: string;
	totalFeesFormatted: string;
	curveValueFormatted: string;
	curveUnitPriceFormatted: string | null;
	unrealizedGainCurveFormatted: string;
	unrealizedGainCurveSign: number;
	estimatedIrCurveFormatted: string;
	netCurveValueFormatted: string;
	totalReturnCurveFormatted: string;
	totalReturnCurveSign: number;
	totalReturnPercentCurveFormatted: string | null;
	netTotalReturnCurveFormatted: string;
	netTotalReturnCurveSign: number;
	netTotalReturnPercentCurveFormatted: string | null;
	xirrCurveGrossFormatted: string | null;
	xirrCurveGrossSign: number | null;
	xirrCurveNetFormatted: string | null;
	xirrCurveNetSign: number | null;
	isEstimated: boolean;
	dataAvailableUntil: string | null;
	market: {
		date: string;
		unitPriceFormatted: string;
		totalValueFormatted: string;
		estimatedIrFormatted: string;
		netValueFormatted: string;
		deltaVsCurveFormatted: string;
		deltaVsCurveSign: number;
		deltaPercentVsCurveFormatted: string | null;
		netDeltaVsCurveFormatted: string;
		netDeltaVsCurveSign: number;
		unrealizedGainFormatted: string;
		unrealizedGainSign: number;
		totalReturnFormatted: string;
		totalReturnSign: number;
		totalReturnPercentFormatted: string | null;
		netTotalReturnFormatted: string;
		netTotalReturnSign: number;
		netTotalReturnPercentFormatted: string | null;
		xirrGrossFormatted: string | null;
		xirrGrossSign: number | null;
		xirrNetFormatted: string | null;
		xirrNetSign: number | null;
	} | null;
	lots: SerializedEvaluatedLot[];
}

export interface SerializedProjectedLot {
	txId: number;
	date: string;
	rateFormatted: string;
	effectiveAnnualRateFormatted: string;
	daysHeldAtTarget: number;
	irRateAtTargetFormatted: string;
	projectedGrossValueFormatted: string;
	projectedEstimatedIrFormatted: string;
	projectedNetValueFormatted: string;
}

export interface SerializedProjectionSummary {
	asOfDate: string;
	targetDate: string;
	businessDays: number;
	calendarDays: number;
	assumedIndexLabel: string | null;
	effectiveAnnualRateFormatted: string | null;
	projectedGrossValueFormatted: string;
	projectedUnitPriceFormatted: string | null;
	projectedEstimatedIrFormatted: string;
	projectedNetValueFormatted: string;
	projectedAdditionalGrossGainFormatted: string;
	projectedAdditionalGrossGainSign: number;
	projectedTotalReturnGrossFormatted: string;
	projectedTotalReturnGrossSign: number;
	projectedTotalReturnPercentGrossFormatted: string | null;
	projectedTotalReturnNetFormatted: string;
	projectedTotalReturnNetSign: number;
	projectedTotalReturnPercentNetFormatted: string | null;
	lots: SerializedProjectedLot[];
}

export interface FixedIncomeAssetListItem {
	id: number;
	name: string;
	ticker: string | null;
	brokerId: number | null;
	brokerName: string | null;
	rfType: RfType | null;
	taxRegime: TaxRegime;
	issuer: string | null;
	indexer: Indexer;
	rateFormatted: string;
	maturityDate: string | null;
	openQuantity: string;
	remainingCostBasisFormatted: string;
	curveValueFormatted: string;
	netCurveValueFormatted: string;
	marketValueFormatted: string | null;
	netMarketValueFormatted: string | null;
	totalReturnCurveFormatted: string;
	totalReturnCurveSign: number;
	totalReturnPercentCurveFormatted: string | null;
	netTotalReturnCurveFormatted: string;
	netTotalReturnCurveSign: number;
	netTotalReturnPercentCurveFormatted: string | null;
	isEstimated: boolean;
	evaluationError: string | null;
}

export interface SerializedTransactionRow {
	id: number;
	assetId: number;
	assetName?: string;
	assetClass?: AssetClass;
	type: TransactionType;
	date: string;
	quantity: string | null;
	unitPriceInput: string | null;
	unitPriceFormatted: string | null;
	grossAmountInput: string;
	grossAmountFormatted: string;
	taxAmountInput: string;
	taxAmountFormatted: string;
	feeAmountInput: string;
	feeAmountFormatted: string;
	contractedRatePercentInput: string | null;
	contractedRateFormatted: string | null;
	splitRatioInput: string | null;
	splitRatioFormatted: string | null;
	notes: string | null;
}

export interface SerializedValuationRow {
	id: number;
	date: string;
	unitPriceFormatted: string;
	source: string;
	notes: string | null;
}

export interface FixedIncomeAssetDetail {
	asset: {
		id: number;
		name: string;
		ticker: string | null;
		brokerId: number | null;
		brokerName: string | null;
		rfType: RfType | null;
		taxRegime: TaxRegime;
		issuer: string | null;
		notes: string | null;
	};
	terms: {
		indexer: Indexer;
		rate: string;
		ratePercentInput: string;
		rateFormatted: string;
		indexLagMonths: number;
		anniversaryDay: number | null;
		effectiveAnniversaryLabel: string | null;
		issueDate: string | null;
		maturityDate: string | null;
	};
	position: SerializedPositionSummary | null;
	projectionTargetDate: string | null;
	isCustomProjectionTarget: boolean;
	projection: SerializedProjectionSummary | null;
	evaluationError: string | null;
	transactions: SerializedTransactionRow[];
	valuations: SerializedValuationRow[];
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
 * Return -1, 0, or 1 representing the sign of a Decimal for UI styling.
 */
export function decimalSign(value: { isZero: () => boolean; isNegative: () => boolean }): number {
	if (value.isZero()) return 0;
	return value.isNegative() ? -1 : 1;
}

/**
 * Format an arbitrary-precision quantity string cleanly without trailing zeros.
 */
export function formatQuantity(value: string): string {
	return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

/**
 * Convert a pure FixedIncomePositionSummary into plain serializable objects for SvelteKit.
 */
function serializePositionSummary(
	pos: FixedIncomePositionSummary,
	indexer: Indexer
): SerializedPositionSummary {
	return {
		asOfDate: pos.asOfDate,
		openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
		totalInvestedFormatted: formatBRL(pos.ledger.totalInvested),
		remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
		totalCouponsNetFormatted: formatBRL(pos.ledger.totalCouponsNet),
		totalAmortizationsNetFormatted: formatBRL(pos.ledger.totalAmortizationsNet),
		totalSalesNetFormatted: formatBRL(pos.ledger.totalSalesNet),
		totalCashReceivedNetFormatted: formatBRL(pos.ledger.totalCashReceivedNet),
		totalTaxPaidFormatted: formatBRL(pos.ledger.totalTaxPaid),
		totalFeesFormatted: formatBRL(pos.ledger.totalFees),
		curveValueFormatted: formatBRL(pos.curve.totalCurveValue),
		curveUnitPriceFormatted: pos.curveUnitPrice ? formatPU(pos.curveUnitPrice) : null,
		unrealizedGainCurveFormatted: formatBRL(pos.unrealizedGainCurve),
		unrealizedGainCurveSign: decimalSign(pos.unrealizedGainCurve),
		estimatedIrCurveFormatted: formatBRL(pos.estimatedIrCurve),
		netCurveValueFormatted: formatBRL(pos.netCurveValue),
		totalReturnCurveFormatted: formatBRL(pos.totalReturnCurve),
		totalReturnCurveSign: decimalSign(pos.totalReturnCurve),
		totalReturnPercentCurveFormatted: pos.totalReturnPercentCurve
			? formatPercent(pos.totalReturnPercentCurve)
			: null,
		netTotalReturnCurveFormatted: formatBRL(pos.netTotalReturnCurve),
		netTotalReturnCurveSign: decimalSign(pos.netTotalReturnCurve),
		netTotalReturnPercentCurveFormatted: pos.netTotalReturnPercentCurve
			? formatPercent(pos.netTotalReturnPercentCurve)
			: null,
		xirrCurveGrossFormatted: pos.xirrCurveGross ? formatPercent(pos.xirrCurveGross) : null,
		xirrCurveGrossSign: pos.xirrCurveGross ? decimalSign(pos.xirrCurveGross) : null,
		xirrCurveNetFormatted: pos.xirrCurveNet ? formatPercent(pos.xirrCurveNet) : null,
		xirrCurveNetSign: pos.xirrCurveNet ? decimalSign(pos.xirrCurveNet) : null,
		isEstimated: pos.curve.isEstimated,
		dataAvailableUntil: pos.curve.dataAvailableUntil,
		market: pos.market
			? {
					date: pos.market.date,
					unitPriceFormatted: formatPU(pos.market.unitPrice),
					totalValueFormatted: formatBRL(pos.market.totalValue),
					estimatedIrFormatted: formatBRL(pos.market.estimatedIr),
					netValueFormatted: formatBRL(pos.market.netValue),
					deltaVsCurveFormatted: formatBRL(pos.market.deltaVsCurve),
					deltaVsCurveSign: decimalSign(pos.market.deltaVsCurve),
					deltaPercentVsCurveFormatted: pos.market.deltaPercentVsCurve
						? formatPercent(pos.market.deltaPercentVsCurve)
						: null,
					netDeltaVsCurveFormatted: formatBRL(pos.market.netDeltaVsCurve),
					netDeltaVsCurveSign: decimalSign(pos.market.netDeltaVsCurve),
					unrealizedGainFormatted: formatBRL(pos.market.unrealizedGain),
					unrealizedGainSign: decimalSign(pos.market.unrealizedGain),
					totalReturnFormatted: formatBRL(pos.market.totalReturn),
					totalReturnSign: decimalSign(pos.market.totalReturn),
					totalReturnPercentFormatted: pos.market.totalReturnPercent
						? formatPercent(pos.market.totalReturnPercent)
						: null,
					netTotalReturnFormatted: formatBRL(pos.market.netTotalReturn),
					netTotalReturnSign: decimalSign(pos.market.netTotalReturn),
					netTotalReturnPercentFormatted: pos.market.netTotalReturnPercent
						? formatPercent(pos.market.netTotalReturnPercent)
						: null,
					xirrGrossFormatted: pos.market.xirrGross ? formatPercent(pos.market.xirrGross) : null,
					xirrGrossSign: pos.market.xirrGross ? decimalSign(pos.market.xirrGross) : null,
					xirrNetFormatted: pos.market.xirrNet ? formatPercent(pos.market.xirrNet) : null,
					xirrNetSign: pos.market.xirrNet ? decimalSign(pos.market.xirrNet) : null
				}
			: null,
		lots: pos.lots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			quantity: formatQuantity(lot.quantity.toFixed(6)),
			rateFormatted: formatIndexerRate(indexer, lot.rate),
			daysHeld: lot.daysHeld,
			irRateFormatted: formatPercent(lot.irRate, 1),
			costBasisFormatted: formatBRL(lot.costBasis),
			unitCostFormatted: formatPU(lot.unitCost),
			curveValueFormatted: formatBRL(lot.curveValue),
			curveUnitPriceFormatted: formatPU(lot.curveUnitPrice),
			unrealizedGainCurveFormatted: formatBRL(lot.unrealizedGainCurve),
			unrealizedGainCurveSign: decimalSign(lot.unrealizedGainCurve),
			estimatedIrCurveFormatted: formatBRL(lot.estimatedIrCurve),
			netCurveValueFormatted: formatBRL(lot.netCurveValue),
			marketValueFormatted: lot.marketValue ? formatBRL(lot.marketValue) : null,
			marketDeltaFormatted: lot.marketDeltaVsCurve ? formatBRL(lot.marketDeltaVsCurve) : null,
			marketDeltaSign: lot.marketDeltaVsCurve ? decimalSign(lot.marketDeltaVsCurve) : null,
			estimatedIrMarketFormatted: lot.estimatedIrMarket ? formatBRL(lot.estimatedIrMarket) : null,
			netMarketValueFormatted: lot.netMarketValue ? formatBRL(lot.netMarketValue) : null
		}))
	};
}

/**
 * Convert a pure FixedIncomeProjectionResult into plain serializable objects for SvelteKit.
 */
function serializeProjectionSummary(
	proj: FixedIncomeProjectionResult,
	indexer: Indexer
): SerializedProjectionSummary {
	return {
		asOfDate: proj.asOfDate,
		targetDate: proj.targetDate,
		businessDays: proj.businessDays,
		calendarDays: proj.calendarDays,
		assumedIndexLabel: proj.assumedIndex
			? `${proj.assumedIndex.indexName} ${formatPercent(proj.assumedIndex.annualRate)} a.a.`
			: null,
		effectiveAnnualRateFormatted: proj.effectiveAnnualRate
			? formatPercent(proj.effectiveAnnualRate)
			: null,
		projectedGrossValueFormatted: formatBRL(proj.projectedGrossValue),
		projectedUnitPriceFormatted: proj.projectedUnitPrice ? formatPU(proj.projectedUnitPrice) : null,
		projectedEstimatedIrFormatted: formatBRL(proj.projectedEstimatedIr),
		projectedNetValueFormatted: formatBRL(proj.projectedNetValue),
		projectedAdditionalGrossGainFormatted: formatBRL(proj.projectedAdditionalGrossGain),
		projectedAdditionalGrossGainSign: decimalSign(proj.projectedAdditionalGrossGain),
		projectedTotalReturnGrossFormatted: formatBRL(proj.projectedTotalReturnGross),
		projectedTotalReturnGrossSign: decimalSign(proj.projectedTotalReturnGross),
		projectedTotalReturnPercentGrossFormatted: proj.projectedTotalReturnPercentGross
			? formatPercent(proj.projectedTotalReturnPercentGross)
			: null,
		projectedTotalReturnNetFormatted: formatBRL(proj.projectedTotalReturnNet),
		projectedTotalReturnNetSign: decimalSign(proj.projectedTotalReturnNet),
		projectedTotalReturnPercentNetFormatted: proj.projectedTotalReturnPercentNet
			? formatPercent(proj.projectedTotalReturnPercentNet)
			: null,
		lots: proj.lots.map((lot) => ({
			txId: lot.txId,
			date: lot.date,
			rateFormatted: formatIndexerRate(indexer, lot.rate),
			effectiveAnnualRateFormatted: formatPercent(lot.effectiveAnnualRate),
			daysHeldAtTarget: lot.daysHeldAtTarget,
			irRateAtTargetFormatted: formatPercent(lot.irRateAtTarget, 1),
			projectedGrossValueFormatted: formatBRL(lot.projectedGrossValue),
			projectedEstimatedIrFormatted: formatBRL(lot.projectedEstimatedIr),
			projectedNetValueFormatted: formatBRL(lot.projectedNetValue)
		}))
	};
}

/**
 * Build a human-readable label explaining the effective IPCA anniversary rule in use
 * (explicit override vs. auto-derived from paper type, issue date, or BUY date).
 */
function formatEffectiveAnniversaryLabel(
	config: ResolvedAnniversaryConfig,
	assetTxs: ReadonlyArray<{ type: TransactionType; date: string }>
): string {
	switch (config.source) {
		case 'MANUAL':
			return `dia ${config.anniversaryDay} (sobrescrito)`;
		case 'TYPE_DEFAULT':
			return `dia ${config.anniversaryDay} (auto)`;
		case 'ISSUE_DATE':
			return `dia ${config.anniversaryDay} (auto — emissão)`;
		case 'LOT_DATE': {
			const buyDays = new Set(
				assetTxs.filter((tx) => tx.type === 'BUY').map((tx) => parseIsoDate(tx.date).day)
			);
			if (buyDays.size === 1) {
				const [onlyDay] = buyDays;
				return `dia ${onlyDay} (auto — compra)`;
			}
			if (buyDays.size > 1) {
				return 'por lote (auto — compra)';
			}
			return 'mês civil (fallback)';
		}
		case 'CALENDAR':
			return 'mês civil (auto)';
	}
}

/**
 * List all Renda Fixa assets with their evaluated Curva vs. Mercado summary.
 */
export function listFixedIncomeAssets(
	db: CrivoDb,
	asOfDate = getTodayIsoDate()
): FixedIncomeAssetListItem[] {
	const rows = db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.innerJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.assetClass, 'RENDA_FIXA'))
		.orderBy(asc(assets.name))
		.all();

	if (rows.length === 0) return [];

	const marketData = loadMarketDataContext(db);
	const brokerRows = db.select().from(brokers).all();
	const brokerNameById = new Map(brokerRows.map((b) => [b.id, b.name]));
	const allTxs = db.select().from(transactions).all();
	const allVals = db.select().from(marketValuations).all();

	const txsByAsset = new Map<number, typeof allTxs>();
	for (const tx of allTxs) {
		const list = txsByAsset.get(tx.assetId);
		if (list) list.push(tx);
		else txsByAsset.set(tx.assetId, [tx]);
	}

	const valsByAsset = new Map<number, typeof allVals>();
	for (const val of allVals) {
		const list = valsByAsset.get(val.assetId);
		if (list) list.push(val);
		else valsByAsset.set(val.assetId, [val]);
	}

	return rows.map(({ asset, terms }) => {
		const assetTxs = txsByAsset.get(asset.id) ?? [];
		const assetVals = valsByAsset.get(asset.id) ?? [];
		const brokerName = asset.brokerId ? (brokerNameById.get(asset.brokerId) ?? null) : null;

		try {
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
				rfType: asset.rfType,
				taxRegime: asset.taxRegime,
				issuer: asset.issuer,
				indexer: terms.indexer,
				rateFormatted: formatIndexerRate(terms.indexer, terms.rate),
				maturityDate: terms.maturityDate,
				openQuantity: formatQuantity(pos.ledger.openQuantity.toFixed(6)),
				remainingCostBasisFormatted: formatBRL(pos.ledger.remainingCostBasis),
				curveValueFormatted: formatBRL(pos.curve.totalCurveValue),
				netCurveValueFormatted: formatBRL(pos.netCurveValue),
				marketValueFormatted: pos.market ? formatBRL(pos.market.totalValue) : null,
				netMarketValueFormatted: pos.market ? formatBRL(pos.market.netValue) : null,
				totalReturnCurveFormatted: formatBRL(pos.totalReturnCurve),
				totalReturnCurveSign: decimalSign(pos.totalReturnCurve),
				totalReturnPercentCurveFormatted: pos.totalReturnPercentCurve
					? formatPercent(pos.totalReturnPercentCurve)
					: null,
				netTotalReturnCurveFormatted: formatBRL(pos.netTotalReturnCurve),
				netTotalReturnCurveSign: decimalSign(pos.netTotalReturnCurve),
				netTotalReturnPercentCurveFormatted: pos.netTotalReturnPercentCurve
					? formatPercent(pos.netTotalReturnPercentCurve)
					: null,
				isEstimated: pos.curve.isEstimated,
				evaluationError: null
			};
		} catch (err) {
			return {
				id: asset.id,
				name: asset.name,
				ticker: asset.ticker,
				brokerId: asset.brokerId ?? null,
				brokerName,
				rfType: asset.rfType,
				taxRegime: asset.taxRegime,
				issuer: asset.issuer,
				indexer: terms.indexer,
				rateFormatted: formatIndexerRate(terms.indexer, terms.rate),
				maturityDate: terms.maturityDate,
				openQuantity: '0',
				remainingCostBasisFormatted: '—',
				curveValueFormatted: '—',
				netCurveValueFormatted: '—',
				marketValueFormatted: null,
				netMarketValueFormatted: null,
				totalReturnCurveFormatted: '—',
				totalReturnCurveSign: 0,
				totalReturnPercentCurveFormatted: null,
				netTotalReturnCurveFormatted: '—',
				netTotalReturnCurveSign: 0,
				netTotalReturnPercentCurveFormatted: null,
				isEstimated: false,
				evaluationError: err instanceof Error ? err.message : 'Erro ao calcular posição.'
			};
		}
	});
}

/**
 * Serialize a raw transactions table row with both formatted display values
 * and exact unformatted decimal inputs for in-place editing.
 */
export function serializeTransactionRow(
	tx: typeof transactions.$inferSelect,
	indexer: Indexer | null,
	assetName?: string,
	assetClass?: AssetClass
): SerializedTransactionRow {
	return {
		id: tx.id,
		assetId: tx.assetId,
		...(assetName !== undefined ? { assetName } : {}),
		...(assetClass !== undefined ? { assetClass } : {}),
		type: tx.type,
		date: tx.date,
		quantity: tx.quantity ? formatQuantity(tx.quantity) : null,
		unitPriceInput: tx.unitPrice ? formatQuantity(tx.unitPrice) : null,
		unitPriceFormatted: tx.unitPrice ? formatPU(tx.unitPrice) : null,
		grossAmountInput: formatQuantity(tx.grossAmount),
		grossAmountFormatted: formatBRL(tx.grossAmount),
		taxAmountInput: formatQuantity(tx.taxAmount),
		taxAmountFormatted: formatBRL(tx.taxAmount),
		feeAmountInput: formatQuantity(tx.feeAmount),
		feeAmountFormatted: formatBRL(tx.feeAmount),
		contractedRatePercentInput: tx.contractedRate
			? formatQuantity(d(tx.contractedRate).times(HUNDRED).toFixed(6))
			: null,
		contractedRateFormatted:
			tx.contractedRate && indexer ? formatIndexerRate(indexer, tx.contractedRate) : null,
		splitRatioInput: tx.splitRatio ? formatQuantity(tx.splitRatio) : null,
		splitRatioFormatted: tx.splitRatio
			? `×${formatQuantity(tx.splitRatio).replace('.', ',')}`
			: null,
		notes: tx.notes
	};
}

/**
 * Load full detail for a single Renda Fixa asset, including evaluated Curva vs. Mercado,
 * open lots, transaction history, and market valuation snapshots.
 */
export function getFixedIncomeAssetDetail(
	db: CrivoDb,
	assetId: number,
	asOfDate = getTodayIsoDate(),
	projectToDate?: string | null
): FixedIncomeAssetDetail | null {
	const row = db
		.select({ asset: assets, terms: fixedIncomeTerms })
		.from(assets)
		.innerJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.id, assetId))
		.get();

	if (!row) return null;

	const brokerRow = row.asset.brokerId
		? db
				.select({ name: brokers.name })
				.from(brokers)
				.where(eq(brokers.id, row.asset.brokerId))
				.get()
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

	const marketData = loadMarketDataContext(db);
	const annConfig = resolveAnniversaryConfig({
		rfType: row.asset.rfType,
		indexer: row.terms.indexer,
		anniversaryDayOverride: row.terms.anniversaryDay,
		issueDate: row.terms.issueDate
	});

	const projectionTargetDate = projectToDate ?? row.terms.maturityDate ?? null;
	const isCustomProjectionTarget = Boolean(
		projectToDate && projectToDate !== row.terms.maturityDate
	);

	let position: SerializedPositionSummary | null = null;
	let projection: SerializedProjectionSummary | null = null;
	let evaluationError: string | null = null;
	try {
		const evaluated = evaluateFixedIncomePosition({
			terms: {
				...row.terms,
				anniversaryDay: annConfig.anniversaryDay,
				useLotDateAnniversary: annConfig.useLotDateAnniversary
			},
			taxRegime: row.asset.taxRegime,
			transactions: assetTxs,
			marketValuations: assetVals,
			asOfDate,
			indexRates: marketData.indexRates,
			assumptions: marketData.assumptions
		});
		position = serializePositionSummary(evaluated, row.terms.indexer);

		if (
			evaluated.ledger.openQuantity.gt(ZERO) &&
			projectionTargetDate &&
			projectionTargetDate > asOfDate
		) {
			const taxPaidByTxId = new Map(
				evaluated.ledger.openLots.map((lot) => [lot.txId, lot.taxAlreadyPaid])
			);
			const rawProjection = projectFixedIncomePosition({
				indexer: row.terms.indexer,
				taxRegime: row.asset.taxRegime,
				asOfDate,
				targetDate: projectionTargetDate,
				lots: evaluated.lots.map((lot) => ({
					txId: lot.txId,
					date: lot.date,
					quantity: lot.quantity,
					costBasis: lot.costBasis,
					rate: lot.rate,
					curveValue: lot.curveValue,
					taxAlreadyPaid: taxPaidByTxId.get(lot.txId) ?? ZERO
				})),
				assumptions: marketData.assumptions,
				totalInvested: evaluated.ledger.totalInvested,
				returnedCashNet: evaluated.ledger.totalCashReceivedNet.plus(evaluated.ledger.totalSalesNet)
			});
			projection = serializeProjectionSummary(rawProjection, row.terms.indexer);
		}
	} catch (err) {
		evaluationError = err instanceof Error ? err.message : 'Erro ao avaliar posição.';
	}

	return {
		asset: {
			id: row.asset.id,
			name: row.asset.name,
			ticker: row.asset.ticker,
			brokerId: row.asset.brokerId ?? null,
			brokerName: brokerRow?.name ?? null,
			rfType: row.asset.rfType,
			taxRegime: row.asset.taxRegime,
			issuer: row.asset.issuer,
			notes: row.asset.notes
		},
		terms: {
			indexer: row.terms.indexer,
			rate: row.terms.rate,
			ratePercentInput: formatQuantity(d(row.terms.rate).times(HUNDRED).toFixed(6)),
			rateFormatted: formatIndexerRate(row.terms.indexer, row.terms.rate),
			indexLagMonths: row.terms.indexLagMonths,
			anniversaryDay: row.terms.anniversaryDay,
			effectiveAnniversaryLabel:
				row.terms.indexer === 'IPCA_PLUS'
					? formatEffectiveAnniversaryLabel(annConfig, assetTxs)
					: null,
			issueDate: row.terms.issueDate,
			maturityDate: row.terms.maturityDate
		},
		position,
		projectionTargetDate,
		isCustomProjectionTarget,
		projection,
		evaluationError,
		transactions: assetTxs.map((tx) => serializeTransactionRow(tx, row.terms.indexer)),
		valuations: assetVals.map((val) => ({
			id: val.id,
			date: val.date,
			unitPriceFormatted: formatPU(val.unitPrice),
			source: val.source,
			notes: val.notes
		}))
	};
}

/**
 * List all transactions across the portfolio ordered newest-first for the global Ledger view.
 */
export function listGlobalTransactions(db: CrivoDb): SerializedTransactionRow[] {
	const rows = db
		.select({
			tx: transactions,
			assetName: assets.name,
			assetClass: assets.assetClass,
			indexer: fixedIncomeTerms.indexer
		})
		.from(transactions)
		.innerJoin(assets, eq(transactions.assetId, assets.id))
		.leftJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.orderBy(desc(transactions.date), desc(transactions.id))
		.all();

	return rows.map(({ tx, assetName, assetClass, indexer }) =>
		serializeTransactionRow(tx, indexer, assetName, assetClass)
	);
}
