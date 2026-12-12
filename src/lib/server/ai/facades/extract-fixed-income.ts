/**
 * Structured Output AI façade extracting Renda Fixa positions from one or more broker statement
 * documents using the canonical JSON Schema and running the shared idempotent heuristic matcher.
 */
import {
	FIXED_INCOME_IMPORT_JSON_SCHEMA,
	type FixedIncomeImportProposal,
	fixedIncomeStatementExtractionSchema
} from '#lib/ai/fixed-income-import-schema';
import { matchExtractedFixedIncomePositions } from '#lib/ai/fixed-income-matcher';
import { runAiStructured } from '#lib/server/ai/client';
import { type RawDocumentInput, validateDocuments } from '#lib/server/ai/documents';
import { AiEngineError } from '#lib/server/ai/errors';
import { FIXED_INCOME_STRUCTURED_SYSTEM_PROMPT } from '#lib/server/ai/prompts';
import type { UserDb } from '#lib/server/db';
import { loadFixedIncomeMatchContext } from '#lib/server/portfolio/import-fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

const EXTRACTION_SINGLE_USER_PROMPT =
	'Extraia todas as posições de Renda Fixa deste documento de extrato de posições conforme o esquema fornecido.';
const EXTRACTION_MULTI_USER_PROMPT =
	'Extraia todas as posições de Renda Fixa destes documentos de extrato de posições conforme o esquema fornecido.';

/**
 * Extract Renda Fixa positions from uploaded statement documents via AI Structured Output and
 * pair each row against the user's existing portfolio using the shared heuristic matcher.
 */
export async function extractFixedIncomeFromDocuments(
	ctx: UserDb,
	rawDocuments: readonly RawDocumentInput[]
): Promise<FixedIncomeImportProposal> {
	if (rawDocuments.length === 0) {
		throw new AiEngineError('Envie ao menos um documento para extração.', 400);
	}

	const documents = validateDocuments(rawDocuments);
	const prompt =
		documents.length > 1 ? EXTRACTION_MULTI_USER_PROMPT : EXTRACTION_SINGLE_USER_PROMPT;

	const extracted = await runAiStructured(ctx, {
		systemInstruction: FIXED_INCOME_STRUCTURED_SYSTEM_PROMPT,
		prompt,
		documents,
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
