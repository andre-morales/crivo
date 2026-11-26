import { eq } from 'drizzle-orm';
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
 * Validate and insert a new Renda Fixa asset along with its fixed_income_terms row.
 */
export function createFixedIncomeAssetFromForm(
	db: CrivoDb,
	formData: FormData
): MutationResult<{ id: number; name: string }> {
	try {
		const name = getTrimmedString(formData, 'name');
		if (!name) return { ok: false, error: 'Informe o nome do ativo.' };

		const rfTypeRaw = getTrimmedString(formData, 'rfType');
		if (!isOneOf(RF_TYPES, rfTypeRaw)) {
			return { ok: false, error: 'Selecione um tipo de Renda Fixa válido.' };
		}
		const rfType: RfType = rfTypeRaw;

		const indexerRaw = getTrimmedString(formData, 'indexer');
		if (!isOneOf(SUPPORTED_CURVE_INDEXERS, indexerRaw)) {
			return {
				ok: false,
				error: 'Selecione um indexador suportado (Prefixado, % do CDI ou IPCA +).'
			};
		}
		const indexer: SupportedCurveIndexer = indexerRaw;

		const ratePercent = parseRequiredDecimal(formData, 'ratePercent', 'Taxa contratada');
		if (ratePercent.isNegative()) {
			return { ok: false, error: 'A taxa contratada não pode ser negativa.' };
		}
		const rateFraction = ratePercent.div(HUNDRED);

		const taxRegimeRaw = getTrimmedString(formData, 'taxRegime');
		const taxRegime: TaxRegime = isOneOf(TAX_REGIMES, taxRegimeRaw)
			? taxRegimeRaw
			: defaultTaxRegimeForRfType(rfType);

		const anniversaryDay = indexer === 'IPCA_PLUS' ? parseOptionalAnniversaryDay(formData) : null;
		const lagRaw = getNonNegativeInt(formData, 'indexLagMonths');
		const indexLagMonths = lagRaw ?? defaultIndexLagForIndexer(indexer, anniversaryDay);

		const ticker = getOptionalString(formData, 'ticker');
		const issuer = getOptionalString(formData, 'issuer');
		const notes = getOptionalString(formData, 'notes');
		const issueDate = parseOptionalIsoDate(formData, 'issueDate', 'Data de emissão');
		const maturityDate = parseOptionalIsoDate(formData, 'maturityDate', 'Data de vencimento');

		if (issueDate && maturityDate && maturityDate < issueDate) {
			return {
				ok: false,
				error: 'A data de vencimento deve ser posterior à data de emissão.'
			};
		}

		const createdId = db.transaction((tx) => {
			const inserted = tx
				.insert(assets)
				.values({
					name,
					ticker,
					assetClass: 'RENDA_FIXA',
					rfType,
					taxRegime,
					issuer,
					notes
				})
				.returning({ id: assets.id })
				.get();

			tx.insert(fixedIncomeTerms)
				.values({
					assetId: inserted.id,
					indexer,
					rate: toStorageString(rateFraction, 8),
					indexLagMonths,
					anniversaryDay,
					issueDate,
					maturityDate
				})
				.run();

			return inserted.id;
		});

		return { ok: true, data: { id: createdId, name } };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao criar ativo.'
		};
	}
}

/**
 * Update IPCA accrual parameters (anniversaryDay and indexLagMonths) for an existing asset.
 */
export function updateIpcaTermsFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const anniversaryDay = parseOptionalAnniversaryDay(formData);
		const lag = getNonNegativeInt(formData, 'indexLagMonths');
		if (lag === null || lag > 6) {
			return { ok: false, error: 'A defasagem IPCA deve ser entre 0 e 6 meses.' };
		}

		db.update(fixedIncomeTerms)
			.set({ anniversaryDay, indexLagMonths: lag })
			.where(eq(fixedIncomeTerms.assetId, assetId))
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar parâmetros de IPCA.'
		};
	}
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
		const typeRaw = getTrimmedString(formData, 'type');
		if (!isOneOf(RF_TRANSACTION_TYPES, typeRaw)) {
			return { ok: false, error: 'Tipo de lançamento inválido para Renda Fixa.' };
		}
		const type: RfTransactionType = typeRaw;

		const date = parseRequiredIsoDate(formData, 'date', 'Data');
		const brokerId = getPositiveInt(formData, 'brokerId');
		const quantity = parseOptionalDecimal(formData, 'quantity', 'Quantidade');
		const unitPrice = parseOptionalDecimal(formData, 'unitPrice', 'PU / Preço Unitário');
		const grossInput = parseOptionalDecimal(formData, 'grossAmount', 'Valor Bruto');
		const taxAmount = parseOptionalDecimal(formData, 'taxAmount', 'IR Retido') ?? ZERO;
		const feeAmount = parseOptionalDecimal(formData, 'feeAmount', 'Taxas') ?? ZERO;
		const contractedRatePct = parseOptionalDecimal(
			formData,
			'contractedRatePercent',
			'Taxa do lote'
		);
		const notes = getOptionalString(formData, 'notes');

		if (taxAmount.isNegative() || feeAmount.isNegative()) {
			return { ok: false, error: 'IR e taxas não podem ser negativos.' };
		}

		if ((type === 'BUY' || type === 'SELL') && (!quantity || quantity.lte(ZERO))) {
			return { ok: false, error: 'Informe uma quantidade positiva.' };
		}
		if (quantity && quantity.lte(ZERO)) {
			return { ok: false, error: 'A quantidade deve ser maior que zero.' };
		}

		// Allow deriving grossAmount = quantity * unitPrice if grossAmount was left blank
		const grossAmount = grossInput ?? (quantity && unitPrice ? quantity.times(unitPrice) : null);
		if (!grossAmount || grossAmount.lte(ZERO)) {
			return { ok: false, error: 'Informe um valor bruto positivo.' };
		}

		const derivedUnitPrice =
			unitPrice ?? (quantity && quantity.gt(ZERO) ? grossAmount.div(quantity) : null);

		const contractedRateStorage =
			type === 'BUY' && contractedRatePct
				? toStorageString(contractedRatePct.div(HUNDRED), 8)
				: null;

		const candidate = {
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

		// Dry-run FIFO replay to prevent invalid oversells or out-of-order disposal errors
		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();
		replayLotFifoLedger([...existingTxs, { id: Number.MAX_SAFE_INTEGER, ...candidate }]);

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
