/**
 * Server-side context loader and atomic idempotent importer for fixed-income statement documents.
 */
import type Decimal from 'decimal.js';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type {
	BrokerMatchOption,
	ConfirmFixedIncomeImportInput,
	ExistingBuyLotCandidate,
	ExistingFixedIncomeCandidate,
	ExistingManualValuationSnapshot,
	FixedIncomeImportSummary
} from '#lib/ai/fixed-income-import-schema';
import { replayLotFifoLedger } from '#lib/finance/assets/ledger/lot-fifo';
import type { RfType, TransactionType } from '#lib/finance/interfaces';
import { defaultTaxRegimeForRfType, type SupportedCurveIndexer } from '#lib/finance/labels';
import { AiEngineError } from '#lib/server/ai/errors';
import type { CrivoDb, UserDb } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	manualValuations,
	transactions
} from '#lib/server/db/schema';
import { type LoadedAsset, loadPortfolioAssets } from '#lib/server/portfolio/loader';
import { listBrokers } from '#lib/server/portfolio/settings';
import { type IsoDate, isoToBrDate } from '#lib/utils/date';
import { d, HUNDRED, ONE, ZERO } from '#lib/utils/decimal';

const IMPORT_VALUATION_NOTE = 'Importado de extrato via IA';
const AMOUNT_DIFF_TOLERANCE_BRL = d('0.005');

// Transactions that reduce or alter original lot basis, making single-BUY rewriting unsafe.
const LOT_LOCKING_TX_TYPES = new Set<TransactionType>(['SELL', 'MATURITY', 'AMORTIZATION']);

// Only non-spread indexers treat DB rate === 0 as blank; SELIC_PLUS/CDI_PLUS/IPCA_PLUS 0% are
// legitimate contracted spreads (e.g., Tesouro Selic flat) and must never be overwritten as blank.
const NON_SPREAD_ZERO_BLANK_INDEXERS = new Set<SupportedCurveIndexer>(['PRE', 'CDI_PCT']);

type ConfirmRow = ConfirmFixedIncomeImportInput['rows'][number];

interface ExistingAssetRow {
	id: number;
	name: string;
	assetClass: string;
	rfType: RfType | null;
	ticker: string | null;
	brokerId: number | null;
	issuer: string | null;
}

interface UpdateExistingOutcome {
	changed: boolean;
	warning: string | null;
}

/**
 * Snapshot of the user's existing Renda Fixa portfolio and brokers used by the heuristic matcher
 * and client-side per-asset diff review.
 */
export interface FixedIncomeMatchContext {
	existingAssets: ExistingFixedIncomeCandidate[];
	brokers: BrokerMatchOption[];
}

/**
 * Load all Renda Fixa assets and brokers owned by the current user for heuristic matching
 * and per-asset import diff snapshots.
 */
export function loadFixedIncomeMatchContext(ctx: UserDb): FixedIncomeMatchContext {
	const loadedAssets = loadPortfolioAssets(ctx);
	const existingAssets = loadedAssets
		.filter((item) => item.asset.assetClass === 'RENDA_FIXA')
		.map(toExistingFixedIncomeCandidate);

	const brokerOptions: BrokerMatchOption[] = listBrokers(ctx).map((broker) => ({
		id: broker.id,
		name: broker.name
	}));

	return { existingAssets, brokers: brokerOptions };
}

/**
 * Atomically apply a user-confirmed fixed-income import payload:
 * - `NEW` rows create a `RENDA_FIXA` asset, `fixed_income_terms`, initial `BUY` transaction,
 *   and (when `marketValue` is provided) a `manual_valuations` snapshot on `statementDate`.
 * - `UPDATE` rows update `name`/`issuer` when changed, blank-fill only `brokerId`/`ticker`/`rfType`/
 *   `maturityDate`/guarded `rate`, update a clean single `BUY` lot (or insert opening `BUY` when
 *   0 transactions exist; never mutate when 2+ `BUY` lots or any `SELL`/`MATURITY`/`AMORTIZATION`
 *   exist), and idempotently upsert `manual_valuations` when `marketValue !== null`.
 */
export function applyFixedIncomeImport(
	ctx: UserDb,
	input: ConfirmFixedIncomeImportInput
): FixedIncomeImportSummary {
	return ctx.db.transaction((tx) => {
		const txDb = tx as unknown as CrivoDb;

		const includedBrokerIds = new Set<number>();
		for (const row of input.rows) {
			if (row.included && row.brokerId !== null) {
				includedBrokerIds.add(row.brokerId);
			}
		}
		for (const brokerId of includedBrokerIds) {
			assertBrokerOwned(txDb, ctx.userId, brokerId);
		}

		let created = 0;
		let updated = 0;
		let skipped = 0;
		const warnings: string[] = [];
		const seenTargetIds = new Set<number>();
		const valuationDateSet = new Set<IsoDate>();

		for (const row of input.rows) {
			if (!row.included) {
				skipped += 1;
				continue;
			}

			valuationDateSet.add(row.statementDate);

			if (row.targetAssetId === null) {
				insertNewFixedIncomeAsset(txDb, ctx.userId, row);
				created += 1;
			} else {
				// Safety check (defense-in-depth beyond Zod): reject duplicate targetAssetId across
				// included rows so a later row cannot silently clobber an earlier row's writes.
				if (seenTargetIds.has(row.targetAssetId)) {
					throw new AiEngineError(
						'Duas ou mais posições selecionadas apontam para o mesmo ativo existente.',
						400
					);
				}
				seenTargetIds.add(row.targetAssetId);

				const outcome = updateExistingFixedIncomeAsset(txDb, ctx.userId, row.targetAssetId, row);
				if (outcome.warning) {
					warnings.push(outcome.warning);
				}
				// Safety check: only count a matched row as updated when at least one DB mutation ran,
				// keeping the confirmation summary honest when a user confirms a no-op row.
				if (outcome.changed) {
					updated += 1;
				} else {
					skipped += 1;
				}
			}
		}

		return {
			created,
			updated,
			skipped,
			warnings,
			valuationDates: [...valuationDateSet].sort((a, b) => a.localeCompare(b))
		};
	});
}

/**
 * Create a new Renda Fixa asset, its terms, its opening `BUY` lot, and optional market snapshot.
 */
function insertNewFixedIncomeAsset(db: CrivoDb, userId: number, row: ConfirmRow): void {
	const ticker = cleanOptional(row.ticker);
	const issuer = cleanOptional(row.issuer);
	const taxRegime = row.taxRegime ?? defaultTaxRegimeForRfType(row.rfType);
	const rateFraction = d(row.ratePercent ?? 0)
		.div(HUNDRED)
		.toDecimalPlaces(8);
	const quantity =
		row.quantity !== null && row.quantity !== undefined ? d(row.quantity).toDecimalPlaces(8) : ONE;
	const grossAmount = d(row.investedAmount).toDecimalPlaces(8);
	const unitPrice = grossAmount.div(quantity).toDecimalPlaces(8);

	const inserted = db
		.insert(assets)
		.values({
			userId,
			name: row.name,
			ticker,
			brokerId: row.brokerId,
			assetClass: 'RENDA_FIXA',
			rfType: row.rfType,
			taxRegime,
			issuer
		})
		.returning({ id: assets.id })
		.get();

	db.insert(fixedIncomeTerms)
		.values({
			assetId: inserted.id,
			indexer: row.indexer,
			rate: rateFraction,
			indexLagMonths: 0,
			maturityDate: row.maturityDate
		})
		.run();

	db.insert(transactions)
		.values({
			assetId: inserted.id,
			type: 'BUY',
			date: row.buyDate,
			quantity,
			unitPrice,
			grossAmount,
			taxAmount: ZERO,
			feeAmount: ZERO
		})
		.run();

	if (row.marketValue !== null) {
		const marketUnitPrice = d(row.marketValue).div(quantity).toDecimalPlaces(8);
		upsertManualValuation(db, inserted.id, row.statementDate, marketUnitPrice);
	}
}

/**
 * Apply explicit updates (`name`, `issuer`, clean single `BUY` lot, optional valuation) and
 * blank-fill-only enrichments (`brokerId`, `ticker`, `rfType`, `maturityDate`, guarded `rate`)
 * to an existing tenant-owned Renda Fixa asset.
 */
function updateExistingFixedIncomeAsset(
	db: CrivoDb,
	userId: number,
	assetId: number,
	row: ConfirmRow
): UpdateExistingOutcome {
	const existing = db
		.select({
			id: assets.id,
			name: assets.name,
			assetClass: assets.assetClass,
			rfType: assets.rfType,
			ticker: assets.ticker,
			brokerId: assets.brokerId,
			issuer: assets.issuer
		})
		.from(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, userId)))
		.get();

	if (existing?.assetClass !== 'RENDA_FIXA') {
		throw new AiEngineError(`Ativo de Renda Fixa #${assetId} não encontrado.`, 400);
	}

	let changed = applyAssetMetadataPatch(db, userId, existing, row);
	if (applyFixedIncomeTermsPatch(db, assetId, row)) {
		changed = true;
	}

	const lotResult = applyBuyLotUpdate(db, assetId, row.statementDate, row);
	if (lotResult.changed) {
		changed = true;
	}

	if (row.marketValue === null) {
		return { changed, warning: null };
	}

	if (lotResult.openQuantity.lte(ZERO)) {
		const displayName = row.name.trim() || existing.name;
		return {
			changed,
			warning: `Ativo "${displayName}" não possui saldo em aberto em ${isoToBrDate(row.statementDate)} — marcação a mercado ignorada.`
		};
	}

	const marketUnitPrice = d(row.marketValue).div(lotResult.openQuantity).toDecimalPlaces(8);
	upsertManualValuation(db, assetId, row.statementDate, marketUnitPrice);
	return { changed: true, warning: null };
}

/**
 * Update editable metadata (`name`, `issuer`) and blank-fill-only fields (`brokerId`, `ticker`,
 * `rfType`) on an existing asset row.
 */
function applyAssetMetadataPatch(
	db: CrivoDb,
	userId: number,
	existing: ExistingAssetRow,
	row: ConfirmRow
): boolean {
	const assetPatch: Partial<typeof assets.$inferInsert> = {};

	const nextName = row.name.trim();
	if (nextName && nextName !== existing.name) {
		assetPatch.name = nextName;
	}
	const nextIssuer = cleanOptional(row.issuer);
	if (nextIssuer !== cleanOptional(existing.issuer)) {
		assetPatch.issuer = nextIssuer;
	}

	if (existing.brokerId === null && row.brokerId !== null) {
		assetPatch.brokerId = row.brokerId;
	}
	const nextTicker = cleanOptional(row.ticker);
	if (!cleanOptional(existing.ticker) && nextTicker) {
		assetPatch.ticker = nextTicker;
	}
	if (existing.rfType === null) {
		assetPatch.rfType = row.rfType;
	}

	if (Object.keys(assetPatch).length === 0) {
		return false;
	}

	db.update(assets)
		.set(assetPatch)
		.where(and(eq(assets.id, existing.id), eq(assets.userId, userId)))
		.run();
	return true;
}

/**
 * Blank-fill `maturityDate` and guarded zero `rate` on `fixed_income_terms` (or insert terms if
 * a legacy asset row has none).
 */
function applyFixedIncomeTermsPatch(db: CrivoDb, assetId: number, row: ConfirmRow): boolean {
	const existingTerms = db
		.select({
			indexer: fixedIncomeTerms.indexer,
			rate: fixedIncomeTerms.rate,
			maturityDate: fixedIncomeTerms.maturityDate
		})
		.from(fixedIncomeTerms)
		.where(eq(fixedIncomeTerms.assetId, assetId))
		.get();

	if (!existingTerms) {
		if (row.ratePercent === null) {
			return false;
		}
		db.insert(fixedIncomeTerms)
			.values({
				assetId,
				indexer: row.indexer,
				rate: d(row.ratePercent).div(HUNDRED).toDecimalPlaces(8),
				indexLagMonths: 0,
				maturityDate: row.maturityDate
			})
			.run();
		return true;
	}

	const termsPatch: Partial<typeof fixedIncomeTerms.$inferInsert> = {};
	if (existingTerms.maturityDate === null && row.maturityDate !== null) {
		termsPatch.maturityDate = row.maturityDate;
	}

	// Safety check: only blank-fill DB rate === 0 when the indexer matches AND is non-spread
	// (PRE or CDI_PCT). Without both guards, an AI extraction of "100% CDI" against a valid
	// "CDI_PLUS 0%" or "SELIC_PLUS 0%" asset would silently corrupt its curve into "+100% a.a.".
	if (
		existingTerms.rate.eq(ZERO) &&
		row.ratePercent !== null &&
		row.ratePercent > 0 &&
		row.indexer === existingTerms.indexer &&
		NON_SPREAD_ZERO_BLANK_INDEXERS.has(existingTerms.indexer)
	) {
		termsPatch.rate = d(row.ratePercent).div(HUNDRED).toDecimalPlaces(8);
	}

	if (Object.keys(termsPatch).length === 0) {
		return false;
	}

	db.update(fixedIncomeTerms).set(termsPatch).where(eq(fixedIncomeTerms.assetId, assetId)).run();
	return true;
}

/**
 * Insert an opening `BUY` when no transactions exist, or safely update a single clean `BUY` lot
 * (no `SELL`/`MATURITY`/`AMORTIZATION` history) while computing post-mutation `openQuantity`.
 */
function applyBuyLotUpdate(
	db: CrivoDb,
	assetId: number,
	statementDate: IsoDate,
	row: ConfirmRow
): { changed: boolean; openQuantity: Decimal } {
	const existingTxs = db.select().from(transactions).where(eq(transactions.assetId, assetId)).all();

	if (existingTxs.length === 0) {
		const quantity =
			row.quantity !== null && row.quantity !== undefined
				? d(row.quantity).toDecimalPlaces(8)
				: ONE;
		const grossAmount = d(row.investedAmount).toDecimalPlaces(8);
		db.insert(transactions)
			.values({
				assetId,
				type: 'BUY',
				date: row.buyDate,
				quantity,
				unitPrice: grossAmount.div(quantity).toDecimalPlaces(8),
				grossAmount,
				taxAmount: ZERO,
				feeAmount: ZERO
			})
			.run();
		return {
			changed: true,
			openQuantity: row.buyDate <= statementDate ? quantity : ZERO
		};
	}

	const buyTxs = existingTxs.filter((tx) => tx.type === 'BUY');
	const hasLockingTx = existingTxs.some((tx) => LOT_LOCKING_TX_TYPES.has(tx.type));

	// Safety check: lock BUY-lot mutations when the asset has 2+ BUY lots OR any disposal or
	// amortization (SELL/MATURITY/AMORTIZATION), since broker statements report remaining position
	// and rewriting the original BUY would corrupt historical realized gains and FIFO cost basis.
	if (buyTxs.length === 1 && !hasLockingTx) {
		const onlyBuy = buyTxs[0];
		const nextGross = d(row.investedAmount).toDecimalPlaces(8);
		const dateChanged = row.buyDate !== onlyBuy.date;
		const amountChanged = nextGross.minus(onlyBuy.grossAmount).abs().gt(AMOUNT_DIFF_TOLERANCE_BRL);

		if (dateChanged || amountChanged) {
			// Safety check: transactions.quantity is nullable in SQLite; fall back to 1 so division
			// by null/zero can never crash or produce NaN unitPrice.
			const quantity = onlyBuy.quantity?.gt(ZERO) ? onlyBuy.quantity : ONE;
			const nextUnitPrice = nextGross.div(quantity).toDecimalPlaces(8);
			const updatedTx = {
				...onlyBuy,
				date: row.buyDate,
				quantity,
				grossAmount: nextGross,
				unitPrice: nextUnitPrice
			};
			const proposedLedger = existingTxs.map((tx) => (tx.id === onlyBuy.id ? updatedTx : tx));

			// Safety check: dry-run the full FIFO ledger before persisting so any ordering invariant
			// violation rolls back cleanly with a 400 domain error.
			try {
				replayLotFifoLedger(proposedLedger);
			} catch (err) {
				const detail = err instanceof Error ? err.message : 'Lançamento inválido.';
				throw new AiEngineError(`Não foi possível atualizar a aplicação: ${detail}`, 400);
			}

			db.update(transactions)
				.set({
					date: row.buyDate,
					quantity,
					grossAmount: nextGross,
					unitPrice: nextUnitPrice
				})
				.where(and(eq(transactions.id, onlyBuy.id), eq(transactions.assetId, assetId)))
				.run();

			// Safety check: replay openQuantity from proposedLedger (not stale pre-update existingTxs)
			// so a moved buyDate after statementDate accurately yields 0 open quantity.
			return {
				changed: true,
				openQuantity: replayLotFifoLedger(proposedLedger, statementDate).openQuantity
			};
		}
	}

	return {
		changed: false,
		openQuantity: replayLotFifoLedger(existingTxs, statementDate).openQuantity
	};
}

/**
 * Idempotently upsert a manual valuation snapshot for `(assetId, date)`, updating an existing
 * same-date row in place and pruning any duplicate same-date rows.
 */
function upsertManualValuation(
	db: CrivoDb,
	assetId: number,
	date: IsoDate,
	unitPrice: Decimal
): void {
	const existingRows = db
		.select({ id: manualValuations.id })
		.from(manualValuations)
		.where(and(eq(manualValuations.assetId, assetId), eq(manualValuations.date, date)))
		.orderBy(asc(manualValuations.id))
		.all();

	if (existingRows.length === 0) {
		db.insert(manualValuations)
			.values({
				assetId,
				date,
				unitPrice,
				notes: IMPORT_VALUATION_NOTE
			})
			.run();
		return;
	}

	const [primary, ...duplicates] = existingRows;
	db.update(manualValuations)
		.set({
			unitPrice,
			notes: IMPORT_VALUATION_NOTE
		})
		.where(eq(manualValuations.id, primary.id))
		.run();

	if (duplicates.length > 0) {
		db.delete(manualValuations)
			.where(
				inArray(
					manualValuations.id,
					duplicates.map((row) => row.id)
				)
			)
			.run();
	}
}

/**
 * Verify that a brokerId belongs to the current user before referencing it.
 */
function assertBrokerOwned(db: CrivoDb, userId: number, brokerId: number): void {
	const row = db
		.select({ id: brokers.id })
		.from(brokers)
		.where(and(eq(brokers.id, brokerId), eq(brokers.userId, userId)))
		.get();
	if (!row) {
		throw new AiEngineError('Corretora selecionada não encontrada.', 400);
	}
}

/**
 * Trim optional text and collapse empty strings to `null`.
 */
function cleanOptional(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : null;
}

/**
 * Project a loaded Renda Fixa database entity into the matcher and review-diff candidate shape.
 */
function toExistingFixedIncomeCandidate(loaded: LoadedAsset): ExistingFixedIncomeCandidate {
	const buyLots: ExistingBuyLotCandidate[] = [];
	let totalBuyAmount = ZERO;
	let hasNonBuyTransactions = false;

	for (const tx of loaded.transactions) {
		if (tx.type === 'BUY') {
			buyLots.push({
				date: tx.date,
				grossAmount: tx.grossAmount.toNumber()
			});
			totalBuyAmount = totalBuyAmount.plus(tx.grossAmount);
		} else if (LOT_LOCKING_TX_TYPES.has(tx.type)) {
			hasNonBuyTransactions = true;
		}
	}

	let currentOpenQty = ZERO;
	try {
		currentOpenQty = replayLotFifoLedger(loaded.transactions).openQuantity;
	} catch {
		// Fall back to 0 when an existing asset's ledger cannot be replayed
	}

	return {
		id: loaded.asset.id,
		name: loaded.asset.name,
		ticker: loaded.asset.ticker,
		rfType: loaded.asset.rfType,
		issuer: loaded.asset.issuer,
		brokerId: loaded.asset.brokerId,
		indexer: loaded.terms?.indexer ?? null,
		ratePercent: loaded.terms ? loaded.terms.rate.times(HUNDRED).toNumber() : null,
		maturityDate: loaded.terms?.maturityDate ?? null,
		openQuantity: currentOpenQty.toNumber(),
		totalBuyAmount: totalBuyAmount.toNumber(),
		buyLots,
		hasNonBuyTransactions,
		valuations: buildValuationSnapshots(loaded, currentOpenQty)
	};
}

/**
 * Build ascending, date-deduplicated total-BRL market valuation snapshots for diffing.
 */
function buildValuationSnapshots(
	loaded: LoadedAsset,
	currentOpenQty: Decimal
): ExistingManualValuationSnapshot[] {
	// Safety check: manual_valuations has no unique (assetId, date) index; sort by (date, id)
	// and deduplicate per date keeping the latest row (matching mergeAssetValuations).
	const ordered = [...loaded.valuations].sort(
		(a, b) => a.date.localeCompare(b.date) || a.id - b.id
	);
	const byDate = new Map<IsoDate, Decimal>();
	for (const val of ordered) {
		byDate.set(val.date, val.unitPrice);
	}

	const snapshots: ExistingManualValuationSnapshot[] = [];
	for (const [date, unitPrice] of byDate) {
		let openQtyAtDate = ZERO;
		try {
			openQtyAtDate = replayLotFifoLedger(loaded.transactions, date).openQuantity;
		} catch {
			// Fall back below when the ledger cannot be replayed at this historical date
		}
		// Safety check: if a manual valuation predates the recorded BUY (openQtyAtDate === 0),
		// fall back to currentOpenQty when positive rather than reporting a spurious R$ 0,00.
		const effectiveQty = openQtyAtDate.gt(ZERO) ? openQtyAtDate : currentOpenQty;
		if (effectiveQty.lte(ZERO)) continue;
		snapshots.push({
			date,
			marketValue: unitPrice.times(effectiveQty).toDecimalPlaces(2).toNumber()
		});
	}

	return snapshots;
}
