/**
 * Canonical Zod v4 schema, JSON Schema projection, and proposal contracts shared across
 * both AI calling façades (Function Calling and Structured Output) and the review UI.
 */
import { z } from 'zod';
import { RF_TYPES, type RfType, TAX_REGIMES, type TaxRegime } from '#lib/finance/interfaces';
import { SUPPORTED_CURVE_INDEXERS, type SupportedCurveIndexer } from '#lib/finance/labels';
import { type IsoDate, toIsoDate } from '#lib/utils/date';

/**
 * Zod schema for a single Renda Fixa position extracted from a broker statement document.
 */
const extractedFixedIncomeRowSchema = z.object({
	name: z
		.string()
		.min(1)
		.describe(
			'Nome legível do ativo de renda fixa em capitalização natural (não usar TUDO EM MAIÚSCULAS mesmo se o extrato exibir assim; preserve siglas como CDB, LCI, LCA, CRI, CRA, IPCA, CDI; ex.: "CDB Banco 120% CDI" ou "CRI Direcional IPCA + 7,5%").'
		),
	rfType: z
		.enum(RF_TYPES)
		.describe(
			'Tipo do título de Renda Fixa: CDB, LCI, LCA, CRI, CRA, TESOURO, DEBENTURE ou DEBENTURE_INCENTIVADA.'
		),
	ticker: z
		.string()
		.nullable()
		.describe('Código do papel conforme coluna "Código" do extrato, ou null se ausente.'),
	issuer: z
		.string()
		.nullable()
		.describe(
			'Emissor do papel (banco, empresa ou securitizadora) em capitalização natural (preserve siglas como BTG, MRV), ou null se não identificável.'
		),
	indexer: z
		.enum(SUPPORTED_CURVE_INDEXERS)
		.describe(
			'Indexador normalizado: PRE (prefixado), CDI_PCT (% do CDI), CDI_PLUS (CDI + spread), IPCA_PLUS (IPCA + spread) ou SELIC_PLUS (Selic + spread).'
		),
	ratePercent: z
		.number()
		.min(0)
		.nullable()
		.describe(
			'Taxa contratada em pontos percentuais (ex.: 110 para "110% CDI", 6.5 para "IPCA + 6,5%", 13.25 para "13,25% a.a."), ou null se não constar no documento.'
		),
	buyDate: z.iso
		.date()
		.describe('Data de aplicação no formato ISO YYYY-MM-DD (coluna "Data de aplicação").'),
	maturityDate: z.iso
		.date()
		.nullable()
		.describe('Data de vencimento no formato ISO YYYY-MM-DD (coluna "Vencimento"), ou null.'),
	investedAmount: z
		.number()
		.positive()
		.describe('Valor de aplicação original em reais (BRL), número positivo.'),
	grossValue: z
		.number()
		.min(0)
		.nullable()
		.describe('Valor bruto atual em BRL (coluna "Valor bruto"), ou null se ausente.'),
	irAmount: z
		.number()
		.min(0)
		.nullable()
		.describe('Imposto de Renda estimado em BRL (coluna "IR"), ou null se ausente.'),
	netValue: z
		.number()
		.min(0)
		.nullable()
		.describe('Valor líquido atual em BRL (coluna "Valor líquido"), ou null se ausente.'),
	marketValue: z
		.number()
		.positive()
		.nullable()
		.describe('Valor de mercado (marcação a mercado) em BRL (coluna "Valor de mercado"), ou null.'),
	quantity: z
		.number()
		.positive()
		.nullable()
		.describe('Quantidade de papéis/unidades se explicitamente informada na tabela, ou null.'),
	brokerName: z
		.string()
		.nullable()
		.describe(
			'Nome da corretora/instituição custodiante desta posição (do cabeçalho do extrato ou da coluna de corretora em extratos da B3), ou null se ausente.'
		),
	statementDate: z.iso
		.date()
		.nullable()
		.describe(
			'Data de referência/cotação desta posição (ex.: data do extrato ou data da última marcação) em YYYY-MM-DD, ou null se ausente.'
		)
});

/**
 * Root Zod schema for an extracted broker fixed-income positions statement.
 */
export const fixedIncomeStatementExtractionSchema = z.object({
	skippedNonRfCount: z
		.number()
		.int()
		.min(0)
		.describe(
			'Quantidade de posições ignoradas por não serem de Renda Fixa (ex.: Fundos, Ações, FIIs, ETFs).'
		),
	positions: z
		.array(extractedFixedIncomeRowSchema)
		.describe('Lista de todas as posições de Renda Fixa encontradas nos documentos anexados.')
});

/**
 * Canonical JSON Schema shared directly by AI tool declarations (`parametersJsonSchema`)
 * and Structured Output (`responseJsonSchema`).
 */
export const FIXED_INCOME_IMPORT_JSON_SCHEMA: Record<string, unknown> = z.toJSONSchema(
	fixedIncomeStatementExtractionSchema
);

/**
 * Parsed root payload returned by the AI model before heuristic matching.
 */
export type FixedIncomeStatementExtraction = z.infer<typeof fixedIncomeStatementExtractionSchema>;

/**
 * Single parsed Renda Fixa row returned by the AI model before heuristic matching.
 */
export type ExtractedFixedIncomeRow = z.infer<typeof extractedFixedIncomeRowSchema>;

/**
 * Heuristic match confidence tier for pairing an extracted document row with an existing Crivo asset.
 */
export type MatchConfidence = 'HIGH' | 'MEDIUM' | 'NONE';

/**
 * Extracted fixed-income row enriched with heuristic match suggestion, reasons, and tax cross-check.
 */
export interface MatchedFixedIncomeRow {
	name: string;
	rfType: RfType;
	ticker: string | null;
	issuer: string | null;
	indexer: SupportedCurveIndexer;
	ratePercent: number | null;
	buyDate: IsoDate;
	maturityDate: IsoDate | null;
	investedAmount: number;
	grossValue: number | null;
	irAmount: number | null;
	netValue: number | null;
	marketValue: number | null;
	quantity: number | null;
	statementDate: IsoDate;
	statementDateEstimated: boolean;
	detectedBrokerName: string | null;
	suggestedBrokerId: number | null;
	inferredTaxRegime: TaxRegime;
	taxWarning: string | null;
	suggestedAssetId: number | null;
	confidence: MatchConfidence;
	matchScore: number;
	matchReasons: string[];
}

/**
 * Complete staged import proposal produced identically by both AI calling façades.
 */
export interface FixedIncomeImportProposal {
	skippedNonRfCount: number;
	rows: MatchedFixedIncomeRow[];
}

/**
 * Minimal BUY lot projection used by the heuristic matcher.
 */
export interface ExistingBuyLotCandidate {
	date: IsoDate;
	grossAmount: number;
}

/**
 * Point-in-time manual market valuation snapshot converted into total position BRL value.
 */
export interface ExistingManualValuationSnapshot {
	date: IsoDate;
	marketValue: number;
}

/**
 * Minimal existing Renda Fixa asset projection used by the pure heuristic matcher and review diff.
 */
export interface ExistingFixedIncomeCandidate {
	id: number;
	name: string;
	ticker: string | null;
	rfType: RfType | null;
	issuer: string | null;
	brokerId: number | null;
	indexer: SupportedCurveIndexer | null;
	ratePercent: number | null;
	maturityDate: IsoDate | null;
	openQuantity: number;
	totalBuyAmount: number;
	buyLots: ExistingBuyLotCandidate[];
	hasNonBuyTransactions: boolean;
	valuations: ExistingManualValuationSnapshot[];
}

/**
 * Minimal broker option used for accent-insensitive fuzzy matching.
 */
export interface BrokerMatchOption {
	id: number;
	name: string;
}

/**
 * Summary returned after confirming and applying a fixed-income import proposal.
 */
export interface FixedIncomeImportSummary {
	created: number;
	updated: number;
	skipped: number;
	warnings: string[];
	valuationDates: IsoDate[];
}

const confirmFixedIncomeRowSchema = z
	.object({
		included: z.boolean(),
		targetAssetId: z.number().int().positive().nullable(),
		statementDate: z.iso
			.date({ error: 'Informe uma data base válida para a posição (DD/MM/AAAA).' })
			.transform(toIsoDate),
		brokerId: z.number().int().positive().nullable(),
		name: z.string().trim().min(1, 'Informe o nome do ativo.'),
		rfType: z.enum(RF_TYPES, { error: 'Tipo de Renda Fixa inválido.' }),
		ticker: z.string().trim().nullable(),
		issuer: z.string().trim().nullable(),
		taxRegime: z.enum(TAX_REGIMES).optional(),
		indexer: z.enum(SUPPORTED_CURVE_INDEXERS, { error: 'Indexador inválido.' }),
		ratePercent: z
			.number({ error: 'Taxa inválida.' })
			.min(0, 'A taxa não pode ser negativa.')
			.nullable(),
		buyDate: z.iso.date({ error: 'Data de aplicação inválida.' }).transform(toIsoDate),
		maturityDate: z.iso
			.date({ error: 'Data de vencimento inválida.' })
			.transform(toIsoDate)
			.nullable(),
		investedAmount: z
			.number({ error: 'Informe um valor aplicado positivo.' })
			.positive('O valor aplicado deve ser maior que zero.'),
		marketValue: z
			.number({ error: 'Valor de mercado inválido.' })
			.positive('O valor de mercado deve ser maior que zero.')
			.nullable(),
		quantity: z.number().positive('A quantidade deve ser maior que zero.').nullable().optional()
	})
	.refine(
		(row) => !row.included || row.targetAssetId !== null || row.ratePercent !== null,
		// Safety check: new Renda Fixa assets require a contracted rate for fixed_income_terms, while
		// existing matched assets may legitimately arrive with ratePercent=null when omitted by the PDF.
		{
			path: ['ratePercent'],
			error: 'Informe a taxa contratada para o novo ativo.'
		}
	);

/**
 * Validated payload submitted when the user confirms a fixed-income import table.
 */
export const confirmFixedIncomeImportSchema = z
	.object({
		rows: z.array(confirmFixedIncomeRowSchema).min(1, 'Nenhuma linha para importar.')
	})
	.superRefine((payload, ctx) => {
		// Safety check: disallow targeting the same existing asset from multiple selected rows so
		// later rows cannot silently overwrite earlier metadata, BUY-lot, or same-date valuation writes.
		const seen = new Set<number>();
		for (let i = 0; i < payload.rows.length; i += 1) {
			const row = payload.rows[i];
			if (!row.included || row.targetAssetId === null) continue;
			if (seen.has(row.targetAssetId)) {
				ctx.addIssue({
					code: 'custom',
					path: ['rows', i, 'targetAssetId'],
					message: 'Este ativo já foi selecionado em outra linha.'
				});
				return;
			}
			seen.add(row.targetAssetId);
		}
	});

/**
 * Parsed confirmation payload accepted by `applyFixedIncomeImport`.
 */
export type ConfirmFixedIncomeImportInput = z.output<typeof confirmFixedIncomeImportSchema>;
