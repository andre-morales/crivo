import { z } from 'zod';
import { HUNDRED, toStorageString } from '#lib/finance/decimal';
import {
	defaultTaxRegimeForAssetClass,
	defaultTaxRegimeForRfType,
	SUPPORTED_CURVE_INDEXERS,
	type SupportedCurveIndexer,
	TAX_REGIMES_BY_ASSET_CLASS
} from '#lib/finance/labels';
import {
	ASSET_CLASSES,
	type AssetClass,
	RF_TYPES,
	type RfType,
	TAX_REGIMES,
	type TaxRegime
} from '#lib/server/db/schema';
import {
	isOneOf,
	optionalIsoDate,
	optionalNonNegativeInt,
	optionalPositiveInt,
	optionalString,
	parseFormSchema,
	requiredDecimal,
	requiredEnum,
	requiredString
} from '#lib/server/forms';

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

/**
 * Parse and validate the `assetClass` field from an asset creation form (defaults to `RENDA_FIXA`).
 */
export function parseAssetClassForm(formData: FormData): AssetClass {
	return parseFormSchema(assetClassFormSchema, formData).assetClass;
}

/**
 * Parse and validate fields for FII, ETF, Fundo, or Ação creation/editing.
 */
export function parseNonRfAssetForm(
	assetClass: Exclude<AssetClass, 'RENDA_FIXA'>,
	formData: FormData
): ParsedNonRfAsset {
	return parseFormSchema(buildNonRfAssetSchema(assetClass), formData);
}

/**
 * Parse and validate all fields shared by Renda Fixa asset creation and editing.
 */
export function parseFixedIncomeAssetForm(formData: FormData): ParsedFixedIncomeAsset {
	return parseFormSchema(fixedIncomeAssetSchema, formData);
}

const assetClassFormSchema = z.object({
	assetClass: z.preprocess(
		(value) => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : 'RENDA_FIXA'),
		z.enum(ASSET_CLASSES, { error: 'Selecione uma classe de ativo válida.' })
	)
});

const optionalAnniversaryDaySchema: z.ZodType<number | null> = z.preprocess(
	(value) => (typeof value === 'string' ? value.trim() : ''),
	z.string().transform((raw, ctx) => {
		if (!raw) return null;
		const day = Number(raw);
		if (!Number.isInteger(day) || day < 1 || day > 31) {
			ctx.addIssue({
				code: 'custom',
				message: 'O dia de aniversário deve ser um número inteiro entre 1 e 31.'
			});
			return z.NEVER;
		}
		return day;
	})
);

const fixedIncomeAssetSchema: z.ZodType<ParsedFixedIncomeAsset> = z
	.object({
		name: requiredString('Informe o nome do ativo.'),
		ticker: optionalString,
		brokerId: optionalPositiveInt,
		rfType: requiredEnum(RF_TYPES, 'Selecione um tipo de Renda Fixa válido.'),
		taxRegime: optionalString,
		issuer: optionalString,
		notes: optionalString,
		indexer: requiredEnum(SUPPORTED_CURVE_INDEXERS, 'Selecione um indexador suportado.'),
		ratePercent: requiredDecimal('Taxa contratada').refine(
			(value) => !value.isNegative(),
			'A taxa contratada não pode ser negativa.'
		),
		indexLagMonths: optionalNonNegativeInt.refine(
			(value) => value === null || value <= 6,
			'A defasagem IPCA deve ser entre 0 e 6 meses.'
		),
		anniversaryDay: optionalAnniversaryDaySchema,
		issueDate: optionalIsoDate('Data de emissão'),
		maturityDate: optionalIsoDate('Data de vencimento')
	})
	.superRefine((data, ctx) => {
		if (data.issueDate && data.maturityDate && data.maturityDate < data.issueDate) {
			ctx.addIssue({
				code: 'custom',
				path: ['maturityDate'],
				message: 'A data de vencimento deve ser posterior à data de emissão.'
			});
		}
	})
	.transform((data) => ({
		name: data.name,
		ticker: data.ticker,
		brokerId: data.brokerId,
		rfType: data.rfType,
		taxRegime: isOneOf(TAX_REGIMES, data.taxRegime ?? '')
			? (data.taxRegime as TaxRegime)
			: defaultTaxRegimeForRfType(data.rfType),
		issuer: data.issuer,
		notes: data.notes,
		indexer: data.indexer,
		rateStorage: toStorageString(data.ratePercent.div(HUNDRED), 8),
		indexLagMonths: data.indexLagMonths ?? 0,
		anniversaryDay: data.indexer === 'IPCA_PLUS' ? data.anniversaryDay : null,
		issueDate: data.issueDate,
		maturityDate: data.maturityDate
	}));

/**
 * Build a Zod schema for FII, ETF, Fundo, or Ação asset forms.
 */
function buildNonRfAssetSchema(
	assetClass: Exclude<AssetClass, 'RENDA_FIXA'>
): z.ZodType<ParsedNonRfAsset> {
	const allowedTax = TAX_REGIMES_BY_ASSET_CLASS[assetClass];
	return z
		.object({
			name: requiredString('Informe o nome do ativo.'),
			ticker: optionalString,
			brokerId: optionalPositiveInt,
			taxRegime: optionalString,
			issuer: optionalString,
			notes: optionalString
		})
		.transform((data) => ({
			name: data.name,
			ticker: data.ticker && assetClass !== 'FUNDO' ? data.ticker.toUpperCase() : data.ticker,
			brokerId: data.brokerId,
			taxRegime:
				data.taxRegime && isOneOf(allowedTax, data.taxRegime)
					? data.taxRegime
					: defaultTaxRegimeForAssetClass(assetClass),
			issuer: data.issuer,
			notes: data.notes
		}));
}
