import { and, eq } from 'drizzle-orm';
import { parseIsoDate } from '#lib/finance/calendar';
import { HUNDRED, toStorageString, ZERO } from '#lib/finance/decimal';
import {
	defaultIndexLagForIndexer,
	defaultTaxRegimeForRfType,
	RF_TRANSACTION_TYPES,
	SUPPORTED_CURVE_INDEXERS,
	type RfTransactionType,
	type SupportedCurveIndexer
} from '#lib/finance/labels';
import { replayLotFifoLedger } from '#lib/finance/ledger';
import type { CrivoDb } from '#lib/server/db';
import {
	assets,
	fixedIncomeTerms,
	marketValuations,
	RF_TYPES,
	TAX_REGIMES,
	transactions,
	type RfType,
	type TaxRegime
} from '#lib/server/db/schema';
import {
	getNonNegativeInt,
	getOptionalString,
	getPositiveInt,
	getTrimmedString,
	parseOptionalDecimal,
	parseOptionalIsoDate,
	parseRequiredDecimal,
	parseRequiredIsoDate
} from '#lib/server/forms';

export type MutationResult<T = undefined> =
	({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

interface ParsedFixedIncomeAsset {
	name: string;
	ticker: string | null;
	rfType: RfType;
	taxRegime: TaxRegime;
	issuer: string | null;
	notes: string | null;
	indexer: SupportedCurveIndexer;
	rateStorage: string;
	indexLagMonths: number;
	anniversaryDay: number | null;
	issueDate: string | null;
	maturityDate: string | null;
}

const BUY_DATE_ANNIVERSARY_RF_TYPES = new Set<RfType>(['CDB', 'LCI', 'LCA']);

/**
 * Type guard verifying a form string belongs to a readonly enum tuple.
 */
function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
	return (list as readonly string[]).includes(value);
}

/**
 * Parse and validate an optional anniversary day (1..31) from FormData.
 * Returns null if blank, or throws an Error if out of range.
 */
function parseOptionalAnniversaryDay(formData: FormData): number | null {
	const raw = getTrimmedString(formData, 'anniversaryDay');
	if (!raw) return null;
	const day = Number(raw);
	if (!Number.isInteger(day) || day < 1 || day > 31) {
		throw new Error('O dia de aniversário deve ser um número inteiro entre 1 e 31.');
	}
	return day;
}

/**
 * Parse and validate all fields shared by Renda Fixa asset creation and editing.
 */
function parseFixedIncomeAssetForm(formData: FormData): ParsedFixedIncomeAsset {
	const name = getTrimmedString(formData, 'name');
	if (!name) throw new Error('Informe o nome do ativo.');

	const rfTypeRaw = getTrimmedString(formData, 'rfType');
	if (!isOneOf(RF_TYPES, rfTypeRaw)) {
		throw new Error('Selecione um tipo de Renda Fixa válido.');
	}
	const rfType: RfType = rfTypeRaw;

	const indexerRaw = getTrimmedString(formData, 'indexer');
	if (!isOneOf(SUPPORTED_CURVE_INDEXERS, indexerRaw)) {
		throw new Error('Selecione um indexador suportado (Prefixado, % do CDI ou IPCA +).');
	}
	const indexer: SupportedCurveIndexer = indexerRaw;

	const ratePercent = parseRequiredDecimal(formData, 'ratePercent', 'Taxa contratada');
	if (ratePercent.isNegative()) {
		throw new Error('A taxa contratada não pode ser negativa.');
	}

	const taxRegimeRaw = getTrimmedString(formData, 'taxRegime');
	const taxRegime: TaxRegime = isOneOf(TAX_REGIMES, taxRegimeRaw)
		? taxRegimeRaw
		: defaultTaxRegimeForRfType(rfType);

	const issueDate = parseOptionalIsoDate(formData, 'issueDate', 'Data de emissão');
	const maturityDate = parseOptionalIsoDate(formData, 'maturityDate', 'Data de vencimento');
	if (issueDate && maturityDate && maturityDate < issueDate) {
		throw new Error('A data de vencimento deve ser posterior à data de emissão.');
	}

	const explicitAnniversary =
		indexer === 'IPCA_PLUS' ? parseOptionalAnniversaryDay(formData) : null;
	const anniversaryDay =
		explicitAnniversary ??
		(indexer === 'IPCA_PLUS' && BUY_DATE_ANNIVERSARY_RF_TYPES.has(rfType) && issueDate
			? parseIsoDate(issueDate).day
			: null);

	const lagRaw = getNonNegativeInt(formData, 'indexLagMonths');
	if (lagRaw !== null && lagRaw > 6) {
		throw new Error('A defasagem IPCA deve ser entre 0 e 6 meses.');
	}
	const indexLagMonths = lagRaw ?? defaultIndexLagForIndexer(indexer, anniversaryDay);

	return {
		name,
		ticker: getOptionalString(formData, 'ticker'),
		rfType,
		taxRegime,
		issuer: getOptionalString(formData, 'issuer'),
		notes: getOptionalString(formData, 'notes'),
		indexer,
		rateStorage: toStorageString(ratePercent.div(HUNDRED), 8),
		indexLagMonths,
		anniversaryDay,
		issueDate,
		maturityDate
	};
}

/**
 * Validate and insert a new Renda Fixa asset along with its fixed_income_terms row.
 */
export function createFixedIncomeAssetFromForm(
	db: CrivoDb,
	formData: FormData
): MutationResult<{ id: number; name: string }> {
	try {
		const parsed = parseFixedIncomeAssetForm(formData);

		const createdId = db.transaction((tx) => {
			const inserted = tx
				.insert(assets)
				.values({
					name: parsed.name,
					ticker: parsed.ticker,
					assetClass: 'RENDA_FIXA',
					rfType: parsed.rfType,
					taxRegime: parsed.taxRegime,
					issuer: parsed.issuer,
					notes: parsed.notes
				})
				.returning({ id: assets.id })
				.get();

			tx.insert(fixedIncomeTerms)
				.values({
					assetId: inserted.id,
					indexer: parsed.indexer,
					rate: parsed.rateStorage,
					indexLagMonths: parsed.indexLagMonths,
					anniversaryDay: parsed.anniversaryDay,
					issueDate: parsed.issueDate,
					maturityDate: parsed.maturityDate
				})
				.run();

			return inserted.id;
		});

		return { ok: true, data: { id: createdId, name: parsed.name } };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao criar ativo.'
		};
	}
}

/**
 * Validate and update an existing Renda Fixa asset and its fixed_income_terms in place,
 * preserving all associated transactions and market valuations.
 */
export function updateFixedIncomeAssetFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const parsed = parseFixedIncomeAssetForm(formData);

		db.transaction((tx) => {
			tx.update(assets)
				.set({
					name: parsed.name,
					ticker: parsed.ticker,
					rfType: parsed.rfType,
					taxRegime: parsed.taxRegime,
					issuer: parsed.issuer,
					notes: parsed.notes
				})
				.where(eq(assets.id, assetId))
				.run();

			tx.update(fixedIncomeTerms)
				.set({
					indexer: parsed.indexer,
					rate: parsed.rateStorage,
					indexLagMonths: parsed.indexLagMonths,
					anniversaryDay: parsed.anniversaryDay,
					issueDate: parsed.issueDate,
					maturityDate: parsed.maturityDate
				})
				.where(eq(fixedIncomeTerms.assetId, assetId))
				.run();
		});

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar ativo.'
		};
	}
}

/**
 * When recording the first BUY of a bank-issued IPCA+ title (CDB/LCI/LCA) whose
 * anniversaryDay is still unset, auto-populate anniversaryDay from the purchase date.
 */
function maybeAutoFillBuyAnniversaryDay(
	db: CrivoDb,
	assetId: number,
	buyDate: string,
	hadExistingTransactions: boolean
): void {
	if (hadExistingTransactions) return;

	const row = db
		.select({
			rfType: assets.rfType,
			indexer: fixedIncomeTerms.indexer,
			anniversaryDay: fixedIncomeTerms.anniversaryDay
		})
		.from(assets)
		.innerJoin(fixedIncomeTerms, eq(assets.id, fixedIncomeTerms.assetId))
		.where(eq(assets.id, assetId))
		.get();

	if (
		row &&
		row.rfType &&
		BUY_DATE_ANNIVERSARY_RF_TYPES.has(row.rfType) &&
		row.indexer === 'IPCA_PLUS' &&
		row.anniversaryDay === null
	) {
		db.update(fixedIncomeTerms)
			.set({
				anniversaryDay: parseIsoDate(buyDate).day,
				indexLagMonths: 0
			})
			.where(eq(fixedIncomeTerms.assetId, assetId))
			.run();
	}
}

interface ParsedRfTransaction {
	assetId: number;
	brokerId: number | null;
	type: RfTransactionType;
	date: string;
	quantity: string | null;
	unitPrice: string | null;
	grossAmount: string;
	taxAmount: string;
	feeAmount: string;
	contractedRate: string | null;
	notes: string | null;
}

/**
 * Parse and validate all fields of a Renda Fixa transaction form for creation or editing.
 */
function parseRfTransactionForm(assetId: number, formData: FormData): ParsedRfTransaction {
	const typeRaw = getTrimmedString(formData, 'type');
	if (!isOneOf(RF_TRANSACTION_TYPES, typeRaw)) {
		throw new Error('Tipo de lançamento inválido para Renda Fixa.');
	}
	const type: RfTransactionType = typeRaw;

	const date = parseRequiredIsoDate(formData, 'date', 'Data');
	const brokerId = getPositiveInt(formData, 'brokerId');
	const quantity = parseOptionalDecimal(formData, 'quantity', 'Quantidade');
	const unitPrice = parseOptionalDecimal(formData, 'unitPrice', 'PU / Preço Unitário');
	const grossInput = parseOptionalDecimal(formData, 'grossAmount', 'Valor Bruto');
	const taxAmount = parseOptionalDecimal(formData, 'taxAmount', 'IR Retido') ?? ZERO;
	const feeAmount = parseOptionalDecimal(formData, 'feeAmount', 'Taxas') ?? ZERO;
	const contractedRatePct = parseOptionalDecimal(formData, 'contractedRatePercent', 'Taxa do lote');
	const notes = getOptionalString(formData, 'notes');

	if (taxAmount.isNegative() || feeAmount.isNegative()) {
		throw new Error('IR e taxas não podem ser negativos.');
	}

	if ((type === 'BUY' || type === 'SELL') && (!quantity || quantity.lte(ZERO))) {
		throw new Error('Informe uma quantidade positiva.');
	}
	if (quantity && quantity.lte(ZERO)) {
		throw new Error('A quantidade deve ser maior que zero.');
	}

	// Allow deriving grossAmount = quantity * unitPrice if grossAmount was left blank
	const grossAmount = grossInput ?? (quantity && unitPrice ? quantity.times(unitPrice) : null);
	if (!grossAmount || grossAmount.lte(ZERO)) {
		throw new Error('Informe um valor bruto positivo.');
	}

	const derivedUnitPrice =
		unitPrice ?? (quantity && quantity.gt(ZERO) ? grossAmount.div(quantity) : null);

	const contractedRateStorage =
		type === 'BUY' && contractedRatePct ? toStorageString(contractedRatePct.div(HUNDRED), 8) : null;

	return {
		assetId,
		brokerId,
		type,
		date,
		quantity: quantity ? toStorageString(quantity, 8) : null,
		unitPrice: derivedUnitPrice ? toStorageString(derivedUnitPrice, 8) : null,
		grossAmount: toStorageString(grossAmount, 8),
		taxAmount: toStorageString(taxAmount, 8),
		feeAmount: toStorageString(feeAmount, 8),
		contractedRate: contractedRateStorage,
		notes
	};
}

/**
 * Validate a Renda Fixa ledger entry against existing lots (preventing invalid oversells)
 * and insert it into `transactions`.
 */
export function createRfTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const candidate = parseRfTransactionForm(assetId, formData);

		// Dry-run FIFO replay to prevent invalid oversells or out-of-order disposal errors
		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();
		replayLotFifoLedger([...existingTxs, { id: Number.MAX_SAFE_INTEGER, ...candidate }]);

		db.insert(transactions).values(candidate).run();

		if (candidate.type === 'BUY') {
			maybeAutoFillBuyAnniversaryDay(db, assetId, candidate.date, existingTxs.length > 0);
		}

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao registrar lançamento.'
		};
	}
}

/**
 * Validate and update an existing Renda Fixa transaction in place, dry-running the
 * asset's full LOT_FIFO ledger first so edits cannot introduce invalid oversells.
 */
export function updateRfTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	txId: number,
	formData: FormData
): MutationResult {
	try {
		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();

		if (!existingTxs.some((tx) => tx.id === txId)) {
			return { ok: false, error: 'Lançamento não encontrado.' };
		}

		const candidate = parseRfTransactionForm(assetId, formData);
		const proposedLedger = existingTxs.map((tx) =>
			tx.id === txId ? { id: txId, ...candidate } : tx
		);
		replayLotFifoLedger(proposedLedger);

		db.update(transactions)
			.set({
				brokerId: candidate.brokerId,
				type: candidate.type,
				date: candidate.date,
				quantity: candidate.quantity,
				unitPrice: candidate.unitPrice,
				grossAmount: candidate.grossAmount,
				taxAmount: candidate.taxAmount,
				feeAmount: candidate.feeAmount,
				contractedRate: candidate.contractedRate,
				notes: candidate.notes
			})
			.where(and(eq(transactions.id, txId), eq(transactions.assetId, assetId)))
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar lançamento.'
		};
	}
}

/**
 * Validate and record a manual market PU valuation snapshot for an asset.
 */
export function createMarketValuationFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const date = parseRequiredIsoDate(formData, 'date', 'Data da marcação');
		const unitPrice = parseRequiredDecimal(formData, 'unitPrice', 'PU de mercado');
		if (unitPrice.lte(ZERO)) {
			return { ok: false, error: 'O PU de mercado deve ser maior que zero.' };
		}
		const notes = getOptionalString(formData, 'notes');

		db.insert(marketValuations)
			.values({
				assetId,
				date,
				unitPrice: toStorageString(unitPrice, 8),
				source: 'MANUAL',
				notes
			})
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao registrar marcação a mercado.'
		};
	}
}
