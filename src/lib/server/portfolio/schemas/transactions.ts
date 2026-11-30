import type Decimal from 'decimal.js';
import { z } from 'zod';
import { HUNDRED, toStorageString, ZERO } from '#lib/finance/decimal';
import { TRANSACTION_TYPES_BY_ASSET_CLASS } from '#lib/finance/labels';
import type { AssetClass, TransactionType } from '#lib/server/db/schema';
import {
	isOneOf,
	optionalDecimal,
	optionalString,
	parseFormSchema,
	requiredIsoDate
} from '#lib/server/forms';
import type { IsoDate } from '#lib/utils/date';

interface ParsedTransaction {
	assetId: number;
	type: TransactionType;
	date: IsoDate;
	quantity: string | null;
	unitPrice: string | null;
	grossAmount: string;
	taxAmount: string;
	feeAmount: string;
	contractedRate: string | null;
	splitRatio: string | null;
	notes: string | null;
}

interface RawTransactionInput {
	type: TransactionType;
	date: IsoDate;
	notes: string | null;
	splitRatio: Decimal | null;
	quantity: Decimal | null;
	unitPrice: Decimal | null;
	grossAmount: Decimal | null;
	taxAmount: Decimal | null;
	feeAmount: Decimal | null;
	contractedRatePercent: Decimal | null;
}

/**
 * Parse and validate all fields of a transaction form for any asset class.
 */
export function parseTransactionForm(
	assetId: number,
	assetClass: AssetClass,
	formData: FormData
): ParsedTransaction {
	return parseFormSchema(buildTransactionSchema(assetId, assetClass), formData);
}

/**
 * Build a Zod schema for ledger transaction forms, enforcing type-specific rules.
 */
function buildTransactionSchema(
	assetId: number,
	assetClass: AssetClass
): z.ZodType<ParsedTransaction> {
	const allowedTypes = TRANSACTION_TYPES_BY_ASSET_CLASS[assetClass];

	return z
		.object({
			type: z.preprocess(
				(value) => (typeof value === 'string' ? value.trim() : ''),
				z
					.string()
					.refine(
						(value): value is TransactionType => isOneOf(allowedTypes, value),
						'Tipo de lançamento inválido para esta classe de ativo.'
					)
			),
			date: requiredIsoDate('Data'),
			notes: optionalString,
			splitRatio: optionalDecimal('Fator de desdobramento'),
			quantity: optionalDecimal('Quantidade'),
			unitPrice: optionalDecimal('PU / Cotação'),
			grossAmount: optionalDecimal('Valor Bruto'),
			taxAmount: optionalDecimal('IR Retido'),
			feeAmount: optionalDecimal('Taxas'),
			contractedRatePercent: optionalDecimal('Taxa do lote')
		})
		.transform((data, ctx) => buildParsedTransaction(assetId, assetClass, data, ctx));
}

/**
 * Validate branch-specific transaction invariants and normalize fields for storage.
 */
function buildParsedTransaction(
	assetId: number,
	assetClass: AssetClass,
	data: RawTransactionInput,
	ctx: z.RefinementCtx
): ParsedTransaction {
	if (data.type === 'SPLIT') {
		if (!data.splitRatio) {
			return failIssue(ctx, 'Informe um valor válido para Fator de desdobramento.');
		}
		if (data.splitRatio.lte(ZERO)) {
			return failIssue(ctx, 'O fator de desdobramento deve ser maior que zero.');
		}
		return {
			assetId,
			type: data.type,
			date: data.date,
			quantity: null,
			unitPrice: null,
			grossAmount: '0',
			taxAmount: '0',
			feeAmount: '0',
			contractedRate: null,
			splitRatio: toStorageString(data.splitRatio, 8),
			notes: data.notes
		};
	}

	if (data.type === 'COME_COTAS') {
		if (!data.quantity) {
			return failIssue(ctx, 'Informe um valor válido para Cotas deduzidas.');
		}
		if (data.quantity.lte(ZERO)) {
			return failIssue(ctx, 'A quantidade de cotas deduzidas deve ser maior que zero.');
		}
		const taxAmount = data.taxAmount ?? ZERO;
		if (taxAmount.isNegative()) {
			return failIssue(ctx, 'O IR come-cotas não pode ser negativo.');
		}
		return {
			assetId,
			type: data.type,
			date: data.date,
			quantity: toStorageString(data.quantity, 8),
			unitPrice: null,
			grossAmount: '0',
			taxAmount: toStorageString(taxAmount, 8),
			feeAmount: '0',
			contractedRate: null,
			splitRatio: null,
			notes: data.notes
		};
	}

	const taxAmount = data.taxAmount ?? ZERO;
	const feeAmount = data.feeAmount ?? ZERO;
	if (taxAmount.isNegative() || feeAmount.isNegative()) {
		return failIssue(ctx, 'IR e taxas não podem ser negativos.');
	}
	if (
		(data.type === 'BUY' || data.type === 'SELL') &&
		(!data.quantity || data.quantity.lte(ZERO))
	) {
		return failIssue(ctx, 'Informe uma quantidade positiva.');
	}
	if (data.quantity?.lte(ZERO)) {
		return failIssue(ctx, 'A quantidade deve ser maior que zero.');
	}

	// Allow deriving grossAmount = quantity * unitPrice if grossAmount was left blank
	const grossAmount =
		data.grossAmount ??
		(data.quantity && data.unitPrice ? data.quantity.times(data.unitPrice) : null);
	if (!grossAmount || grossAmount.lte(ZERO)) {
		return failIssue(ctx, 'Informe um valor bruto positivo.');
	}

	const derivedUnitPrice =
		data.unitPrice ?? (data.quantity?.gt(ZERO) ? grossAmount.div(data.quantity) : null);
	const contractedRateStorage =
		assetClass === 'RENDA_FIXA' && data.type === 'BUY' && data.contractedRatePercent
			? toStorageString(data.contractedRatePercent.div(HUNDRED), 8)
			: null;

	return {
		assetId,
		type: data.type,
		date: data.date,
		quantity: data.quantity ? toStorageString(data.quantity, 8) : null,
		unitPrice: derivedUnitPrice ? toStorageString(derivedUnitPrice, 8) : null,
		grossAmount: toStorageString(grossAmount, 8),
		taxAmount: toStorageString(taxAmount, 8),
		feeAmount: toStorageString(feeAmount, 8),
		contractedRate: contractedRateStorage,
		splitRatio: null,
		notes: data.notes
	};
}

/**
 * Attach a custom Zod validation issue and abort the current transform.
 */
function failIssue(ctx: z.RefinementCtx, message: string): never {
	ctx.addIssue(message);
	return z.NEVER;
}
