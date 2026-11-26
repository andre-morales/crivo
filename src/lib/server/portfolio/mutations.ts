import { and, eq } from 'drizzle-orm';
import { HUNDRED, toStorageString, ZERO } from '#lib/finance/decimal';
import {
	defaultTaxRegimeForAssetClass,
	defaultTaxRegimeForRfType,
	SUPPORTED_CURVE_INDEXERS,
	type SupportedCurveIndexer,
	TAX_REGIMES_BY_ASSET_CLASS,
	TRANSACTION_TYPES_BY_ASSET_CLASS
} from '#lib/finance/labels';
import { replayLotFifoLedger, replayWeightedAverageLedger } from '#lib/finance/ledger';
import type { CrivoDb } from '#lib/server/db';
import {
	ASSET_CLASSES,
	type AssetClass,
	assets,
	fixedIncomeTerms,
	marketValuations,
	RF_TYPES,
	type RfType,
	TAX_REGIMES,
	type TaxRegime,
	transactions,
	type TransactionType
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
	brokerId: number | null;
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

interface ParsedNonRfAsset {
	name: string;
	ticker: string | null;
	brokerId: number | null;
	taxRegime: TaxRegime;
	issuer: string | null;
	notes: string | null;
}

interface ParsedTransaction {
	assetId: number;
	type: TransactionType;
	date: string;
	quantity: string | null;
	unitPrice: string | null;
	grossAmount: string;
	taxAmount: string;
	feeAmount: string;
	contractedRate: string | null;
	splitRatio: string | null;
	notes: string | null;
}

/**
 * Validate and insert a new portfolio asset (Renda Fixa, FII, ETF, Fundo, or Ação).
 */
export function createAssetFromForm(
	db: CrivoDb,
	formData: FormData
): MutationResult<{ id: number; name: string; assetClass: AssetClass }> {
	try {
		const rawClass = getTrimmedString(formData, 'assetClass') || 'RENDA_FIXA';
		if (!isOneOf(ASSET_CLASSES, rawClass)) {
			return { ok: false, error: 'Selecione uma classe de ativo válida.' };
		}
		const assetClass: AssetClass = rawClass;

		if (assetClass === 'RENDA_FIXA') {
			const res = createFixedIncomeAssetFromForm(db, formData);
			if (!res.ok) return res;
			return { ok: true, data: { ...res.data, assetClass: 'RENDA_FIXA' } };
		}

		const parsed = parseNonRfAssetForm(assetClass, formData);
		const inserted = db
			.insert(assets)
			.values({
				name: parsed.name,
				ticker: parsed.ticker,
				brokerId: parsed.brokerId,
				assetClass,
				rfType: null,
				taxRegime: parsed.taxRegime,
				issuer: parsed.issuer,
				notes: parsed.notes
			})
			.returning({ id: assets.id })
			.get();

		return { ok: true, data: { id: inserted.id, name: parsed.name, assetClass } };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao criar ativo.'
		};
	}
}

/**
 * Validate and update an existing portfolio asset in place, preserving its assetClass
 * and all associated transactions and market valuations.
 */
export function updateAssetFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const existing = db
			.select({ id: assets.id, assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!existing) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		if (existing.assetClass === 'RENDA_FIXA') {
			return updateFixedIncomeAssetFromForm(db, assetId, formData);
		}

		const parsed = parseNonRfAssetForm(existing.assetClass, formData);
		db.update(assets)
			.set({
				name: parsed.name,
				ticker: parsed.ticker,
				brokerId: parsed.brokerId,
				taxRegime: parsed.taxRegime,
				issuer: parsed.issuer,
				notes: parsed.notes
			})
			.where(eq(assets.id, assetId))
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar ativo.'
		};
	}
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
					brokerId: parsed.brokerId,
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
					brokerId: parsed.brokerId,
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
 * Validate a ledger transaction for any asset class (dry-running FIFO or Weighted Average
 * replay to prevent oversells/out-of-order errors) and insert it into `transactions`.
 */
export function createTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = db
			.select({ assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const candidate = parseTransactionForm(assetId, assetRow.assetClass, formData);
		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();

		dryRunLedger(assetRow.assetClass, [
			...existingTxs,
			{ id: Number.MAX_SAFE_INTEGER, ...candidate }
		]);

		db.insert(transactions).values(candidate).run();
		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao registrar lançamento.'
		};
	}
}

/**
 * Validate and update an existing transaction in place for any asset class,
 * dry-running the asset's full ledger first so edits cannot introduce invalid oversells.
 */
export function updateTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	txId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = db
			.select({ assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();
		if (!existingTxs.some((tx) => tx.id === txId)) {
			return { ok: false, error: 'Lançamento não encontrado.' };
		}

		const candidate = parseTransactionForm(assetId, assetRow.assetClass, formData);
		const proposedLedger = existingTxs.map((tx) =>
			tx.id === txId ? { id: txId, ...candidate } : tx
		);
		dryRunLedger(assetRow.assetClass, proposedLedger);

		db.update(transactions)
			.set({
				type: candidate.type,
				date: candidate.date,
				quantity: candidate.quantity,
				unitPrice: candidate.unitPrice,
				grossAmount: candidate.grossAmount,
				taxAmount: candidate.taxAmount,
				feeAmount: candidate.feeAmount,
				contractedRate: candidate.contractedRate,
				splitRatio: candidate.splitRatio,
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
 * Backwards-compatible wrapper for creating a Renda Fixa transaction.
 */
export function createRfTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	return createTransactionFromForm(db, assetId, formData);
}

/**
 * Backwards-compatible wrapper for updating a Renda Fixa transaction.
 */
export function updateRfTransactionFromForm(
	db: CrivoDb,
	assetId: number,
	txId: number,
	formData: FormData
): MutationResult {
	return updateTransactionFromForm(db, assetId, txId, formData);
}

/**
 * Validate and record a manual market quote / PU valuation snapshot for an asset.
 */
export function createMarketValuationFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const date = parseRequiredIsoDate(formData, 'date', 'Data da marcação');
		const unitPrice = parseRequiredDecimal(formData, 'unitPrice', 'Cotação / PU de mercado');
		if (unitPrice.lte(ZERO)) {
			return { ok: false, error: 'A cotação / PU de mercado deve ser maior que zero.' };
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

/**
 * Dry-run the appropriate ledger accounting replay for an asset class.
 */
function dryRunLedger(
	assetClass: AssetClass,
	txList: Parameters<typeof replayLotFifoLedger>[0]
): void {
	if (assetClass === 'RENDA_FIXA' || assetClass === 'FUNDO') {
		replayLotFifoLedger(txList);
	} else {
		replayWeightedAverageLedger(txList);
	}
}

/**
 * Parse and validate fields for FII, ETF, Fundo, or Ação creation/editing.
 */
function parseNonRfAssetForm(
	assetClass: Exclude<AssetClass, 'RENDA_FIXA'>,
	formData: FormData
): ParsedNonRfAsset {
	const name = getTrimmedString(formData, 'name');
	if (!name) throw new Error('Informe o nome do ativo.');

	const rawTicker = getOptionalString(formData, 'ticker');
	const ticker = rawTicker && assetClass !== 'FUNDO' ? rawTicker.toUpperCase() : rawTicker;

	const allowedTax = TAX_REGIMES_BY_ASSET_CLASS[assetClass];
	const taxRegimeRaw = getTrimmedString(formData, 'taxRegime');
	const taxRegime: TaxRegime = isOneOf(allowedTax, taxRegimeRaw)
		? taxRegimeRaw
		: defaultTaxRegimeForAssetClass(assetClass);

	return {
		name,
		ticker,
		brokerId: getPositiveInt(formData, 'brokerId'),
		taxRegime,
		issuer: getOptionalString(formData, 'issuer'),
		notes: getOptionalString(formData, 'notes')
	};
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
		throw new Error('Selecione um indexador suportado.');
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

	const anniversaryDay = indexer === 'IPCA_PLUS' ? parseOptionalAnniversaryDay(formData) : null;

	const lagRaw = getNonNegativeInt(formData, 'indexLagMonths');
	if (lagRaw !== null && lagRaw > 6) {
		throw new Error('A defasagem IPCA deve ser entre 0 e 6 meses.');
	}
	const indexLagMonths = lagRaw ?? 0;

	return {
		name,
		ticker: getOptionalString(formData, 'ticker'),
		brokerId: getPositiveInt(formData, 'brokerId'),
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
 * Parse and validate all fields of a transaction form for any asset class.
 */
function parseTransactionForm(
	assetId: number,
	assetClass: AssetClass,
	formData: FormData
): ParsedTransaction {
	const allowedTypes = TRANSACTION_TYPES_BY_ASSET_CLASS[assetClass];
	const typeRaw = getTrimmedString(formData, 'type');
	if (!isOneOf(allowedTypes, typeRaw)) {
		throw new Error('Tipo de lançamento inválido para esta classe de ativo.');
	}
	const type: TransactionType = typeRaw;

	const date = parseRequiredIsoDate(formData, 'date', 'Data');
	const notes = getOptionalString(formData, 'notes');

	if (type === 'SPLIT') {
		const splitRatio = parseRequiredDecimal(formData, 'splitRatio', 'Fator de desdobramento');
		if (splitRatio.lte(ZERO)) {
			throw new Error('O fator de desdobramento deve ser maior que zero.');
		}
		return {
			assetId,
			type,
			date,
			quantity: null,
			unitPrice: null,
			grossAmount: '0',
			taxAmount: '0',
			feeAmount: '0',
			contractedRate: null,
			splitRatio: toStorageString(splitRatio, 8),
			notes
		};
	}

	if (type === 'COME_COTAS') {
		const quantity = parseRequiredDecimal(formData, 'quantity', 'Cotas deduzidas');
		if (quantity.lte(ZERO)) {
			throw new Error('A quantidade de cotas deduzidas deve ser maior que zero.');
		}
		const taxAmount = parseOptionalDecimal(formData, 'taxAmount', 'IR come-cotas') ?? ZERO;
		if (taxAmount.isNegative()) {
			throw new Error('O IR come-cotas não pode ser negativo.');
		}
		return {
			assetId,
			type,
			date,
			quantity: toStorageString(quantity, 8),
			unitPrice: null,
			grossAmount: '0',
			taxAmount: toStorageString(taxAmount, 8),
			feeAmount: '0',
			contractedRate: null,
			splitRatio: null,
			notes
		};
	}

	const quantity = parseOptionalDecimal(formData, 'quantity', 'Quantidade');
	const unitPrice = parseOptionalDecimal(formData, 'unitPrice', 'PU / Cotação');
	const grossInput = parseOptionalDecimal(formData, 'grossAmount', 'Valor Bruto');
	const taxAmount = parseOptionalDecimal(formData, 'taxAmount', 'IR Retido') ?? ZERO;
	const feeAmount = parseOptionalDecimal(formData, 'feeAmount', 'Taxas') ?? ZERO;
	const contractedRatePct = parseOptionalDecimal(formData, 'contractedRatePercent', 'Taxa do lote');

	if (taxAmount.isNegative() || feeAmount.isNegative()) {
		throw new Error('IR e taxas não podem ser negativos.');
	}
	if ((type === 'BUY' || type === 'SELL') && (!quantity || quantity.lte(ZERO))) {
		throw new Error('Informe uma quantidade positiva.');
	}
	if (quantity?.lte(ZERO)) {
		throw new Error('A quantidade deve ser maior que zero.');
	}

	// Allow deriving grossAmount = quantity * unitPrice if grossAmount was left blank
	const grossAmount = grossInput ?? (quantity && unitPrice ? quantity.times(unitPrice) : null);
	if (!grossAmount || grossAmount.lte(ZERO)) {
		throw new Error('Informe um valor bruto positivo.');
	}

	const derivedUnitPrice = unitPrice ?? (quantity?.gt(ZERO) ? grossAmount.div(quantity) : null);
	const contractedRateStorage =
		assetClass === 'RENDA_FIXA' && type === 'BUY' && contractedRatePct
			? toStorageString(contractedRatePct.div(HUNDRED), 8)
			: null;

	return {
		assetId,
		type,
		date,
		quantity: quantity ? toStorageString(quantity, 8) : null,
		unitPrice: derivedUnitPrice ? toStorageString(derivedUnitPrice, 8) : null,
		grossAmount: toStorageString(grossAmount, 8),
		taxAmount: toStorageString(taxAmount, 8),
		feeAmount: toStorageString(feeAmount, 8),
		contractedRate: contractedRateStorage,
		splitRatio: null,
		notes
	};
}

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
