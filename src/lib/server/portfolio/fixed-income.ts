/**
 * Renda Fixa detail and global transaction listing services.
 */
import { desc, eq } from 'drizzle-orm';
import { type Serialized, serializeDecimals, ZERO } from '#lib/finance/decimal';
import {
	evaluateFixedIncomePosition,
	type FixedIncomePositionSummary
} from '#lib/finance/fixed-income/position';
import {
	type FixedIncomeProjectionResult,
	projectFixedIncomePosition
} from '#lib/finance/fixed-income/projection';
import { resolveAnniversaryConfig, type ResolvedAnniversaryConfig } from '#lib/finance/labels';
import type { CrivoDb } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	type Indexer,
	marketValuations,
	type RfType,
	type TaxRegime,
	transactions,
	type TransactionType
} from '#lib/server/db/schema';
import {
	loadMarketDataContext,
	toTransactionRow,
	toValuationRow,
	type TransactionRow,
	type ValuationRow
} from '#lib/server/portfolio/loader';
import { getTodayIsoDate, parseIsoDate } from '#lib/utils/date';

export type SerializedFixedIncomePosition = Serialized<FixedIncomePositionSummary>;
export type SerializedProjectionSummary = Serialized<FixedIncomeProjectionResult>;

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
		indexLagMonths: number;
		anniversaryDay: number | null;
		effectiveAnniversaryLabel: string | null;
		issueDate: string | null;
		maturityDate: string | null;
	};
	position: SerializedFixedIncomePosition | null;
	projectionTargetDate: string | null;
	isCustomProjectionTarget: boolean;
	projection: SerializedProjectionSummary | null;
	evaluationError: string | null;
	transactions: TransactionRow[];
	valuations: ValuationRow[];
}

/**
 * Load full detail for a single Renda Fixa asset, including evaluated Curva vs. Mercado,
 * open lots, forward projection, transaction history, and market valuation snapshots.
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

	let position: SerializedFixedIncomePosition | null = null;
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
		position = serializeDecimals(evaluated);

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
			projection = serializeDecimals(rawProjection);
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
		transactions: assetTxs.map((tx) => toTransactionRow(tx, { indexer: row.terms.indexer })),
		valuations: assetVals.map(toValuationRow)
	};
}

/**
 * List all transactions across the portfolio ordered newest-first for the global Ledger view.
 */
export function listGlobalTransactions(db: CrivoDb): TransactionRow[] {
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
		toTransactionRow(tx, { assetName, assetClass, indexer })
	);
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
