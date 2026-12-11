/**
 * Structured Output AI façade extracting Renda Fixa positions from a broker statement document
 * using the canonical JSON Schema and running the shared idempotent heuristic matcher.
 */
import {
	FIXED_INCOME_IMPORT_JSON_SCHEMA,
	type FixedIncomeImportProposal,
	fixedIncomeStatementExtractionSchema
} from '#lib/ai/fixed-income-import-schema';
import { matchExtractedFixedIncomePositions } from '#lib/ai/fixed-income-matcher';
import { runAiStructured } from '#lib/server/ai/client';
import { type RawDocumentInput, validateDocument } from '#lib/server/ai/documents';
import { FIXED_INCOME_STRUCTURED_SYSTEM_PROMPT } from '#lib/server/ai/prompts';
import type { UserDb } from '#lib/server/db';
import { loadFixedIncomeMatchContext } from '#lib/server/portfolio/import-fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

const EXTRACTION_USER_PROMPT =
	'Extraia todas as posições de Renda Fixa deste documento de extrato de posições conforme o esquema fornecido.';

/**
 * Extract Renda Fixa positions from an uploaded statement document via AI Structured Output and
 * pair each row against the user's existing portfolio using the shared heuristic matcher.
 */
export async function extractFixedIncomeFromDocument(
	ctx: UserDb,
	rawDocument: RawDocumentInput
): Promise<FixedIncomeImportProposal> {
	const document = validateDocument(rawDocument);

	const extracted = await runAiStructured(ctx, {
		systemInstruction: FIXED_INCOME_STRUCTURED_SYSTEM_PROMPT,
		prompt: EXTRACTION_USER_PROMPT,
		document,
		schema: fixedIncomeStatementExtractionSchema,
		jsonSchema: FIXED_INCOME_IMPORT_JSON_SCHEMA
	});

	const matchContext = loadFixedIncomeMatchContext(ctx);
	return matchExtractedFixedIncomePositions(
		extracted,
		matchContext.existingAssets,
		matchContext.brokers,
		getTodayIsoDate()
	);
}
