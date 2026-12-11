/**
 * Conversational AI façade backed by Function Calling and SQLite thread persistence.
 */
import {
	FIXED_INCOME_IMPORT_JSON_SCHEMA,
	type FixedIncomeImportProposal,
	fixedIncomeStatementExtractionSchema
} from '#lib/ai/fixed-income-import-schema';
import { matchExtractedFixedIncomePositions } from '#lib/ai/fixed-income-matcher';
import type { AiMessageAttachment, AiMessageProposal, AiProposalStatus } from '#lib/ai/messages';
import { runAiChat } from '#lib/server/ai/client';
import {
	type AiChatMessage,
	type AiConversationSummary,
	getConversation,
	persistChatExchange
} from '#lib/server/ai/conversations';
import { type RawDocumentInput, validateDocument } from '#lib/server/ai/documents';
import type {
	AiConversationTurn,
	AiDocumentInput,
	AiToolCall,
	AiToolDeclaration
} from '#lib/server/ai/driver';
import { AiEngineError } from '#lib/server/ai/errors';
import { ASSISTANT_CHAT_SYSTEM_PROMPT } from '#lib/server/ai/prompts';
import type { UserDb } from '#lib/server/db';
import { loadFixedIncomeMatchContext } from '#lib/server/portfolio/import-fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

const PROPOSE_FIXED_INCOME_TOOL_NAME = 'propose_fixed_income_positions';
const DEFAULT_DOCUMENT_USER_MESSAGE = 'Extraia as posições de Renda Fixa deste documento.';

const PROPOSE_FIXED_INCOME_DECLARATION: AiToolDeclaration = {
	name: PROPOSE_FIXED_INCOME_TOOL_NAME,
	description:
		'Propõe posições de Renda Fixa extraídas de um documento de extrato de posições para revisão e confirmação do usuário antes de gravar no banco de dados.',
	parametersJsonSchema: FIXED_INCOME_IMPORT_JSON_SCHEMA
};

/**
 * Payload accepted by `sendChatMessage`.
 */
export interface SendChatMessageInput {
	conversationId: number | null;
	message: string;
	document?: RawDocumentInput | null;
}

/**
 * Persisted conversation metadata and newly created user/assistant message pair.
 */
export interface SendChatMessageResult {
	conversation: AiConversationSummary;
	userMessage: AiChatMessage;
	assistantMessage: AiChatMessage;
}

/**
 * Send a user message (optionally with an attached document) to the AI model within an
 * existing or new conversation, handle staged Function Calling proposals, and persist the turn.
 */
export async function sendChatMessage(
	ctx: UserDb,
	input: SendChatMessageInput
): Promise<SendChatMessageResult> {
	const trimmedMessage = input.message.trim();
	const rawDocument = input.document ?? null;

	if (!trimmedMessage && !rawDocument) {
		throw new AiEngineError('Digite uma mensagem ou anexe um documento antes de enviar.', 400);
	}

	const document = rawDocument ? validateDocument(rawDocument) : null;

	let history: AiChatMessage[] = [];
	if (input.conversationId !== null) {
		const existing = getConversation(ctx, input.conversationId);
		if (!existing) {
			throw new AiEngineError('Conversa não encontrada.', 404);
		}
		history = existing.messages;
	}

	const effectivePrompt = trimmedMessage || DEFAULT_DOCUMENT_USER_MESSAGE;
	const turns = buildConversationTurns(history, effectivePrompt, document);

	const response = await runAiChat(ctx, {
		systemInstruction: ASSISTANT_CHAT_SYSTEM_PROMPT,
		turns,
		tools: [PROPOSE_FIXED_INCOME_DECLARATION]
	});

	const fixedIncomeProposal = resolveFixedIncomeProposal(ctx, response.toolCalls);
	const assistantProposal: AiMessageProposal | null = fixedIncomeProposal
		? { kind: 'fixed_income_import', data: fixedIncomeProposal }
		: null;
	const assistantContent = response.text || buildProposalSummaryText(fixedIncomeProposal);

	const userAttachments: AiMessageAttachment[] = document
		? [
				{
					filename: document.filename,
					mimeType: document.mimeType,
					sizeBytes: document.bytes.byteLength
				}
			]
		: [];

	return persistChatExchange(ctx, {
		conversationId: input.conversationId,
		userContent: trimmedMessage || `Documento anexado: ${userAttachments[0].filename}`,
		assistantContent,
		userAttachments,
		assistantProposal,
		fallbackTitle: userAttachments[0]?.filename
	});
}

/**
 * Convert stored conversation history plus the current user prompt (and optional document)
 * into provider-agnostic `AiConversationTurn[]`, carrying compact status summaries for past proposals.
 */
function buildConversationTurns(
	history: readonly AiChatMessage[],
	nextUserPrompt: string,
	document: AiDocumentInput | null
): AiConversationTurn[] {
	const turns: AiConversationTurn[] = history.map((msg) => ({
		role: msg.role,
		text: formatHistoricalMessageText(msg)
	}));

	turns.push({
		role: 'USER',
		text: nextUserPrompt,
		document
	});

	return turns;
}

/**
 * Format a persisted message with lightweight metadata notes so multi-turn follow-ups
 * retain awareness of previous document uploads and import proposals without re-sending files.
 */
function formatHistoricalMessageText(msg: AiChatMessage): string {
	const segments: string[] = [msg.content];
	if (msg.attachments.length > 0) {
		const names = msg.attachments.map((att) => att.filename).join(', ');
		segments.push(`[Anexo enviado anteriormente: ${names}]`);
	}
	if (msg.proposal) {
		segments.push(formatProposalHistoryNote(msg.proposal, msg.proposalStatus));
	}
	return segments.join('\n');
}

/**
 * Summarize a persisted proposal envelope as a compact text tag for multi-turn AI context.
 */
function formatProposalHistoryNote(
	proposal: AiMessageProposal,
	status: AiProposalStatus | null
): string {
	switch (proposal.kind) {
		case 'fixed_income_import':
			return `[Proposta de importação de ${proposal.data.rows.length} ativo(s) de Renda Fixa — status: ${status ?? 'PENDING'}]`;
		case 'unknown':
			return `[Proposta — status: ${status ?? 'PENDING'}]`;
	}
}

/**
 * Validate a `propose_fixed_income_positions` tool call against the canonical schema
 * and run the shared deterministic heuristic matcher against the user's portfolio.
 */
function resolveFixedIncomeProposal(
	ctx: UserDb,
	toolCalls: readonly AiToolCall[]
): FixedIncomeImportProposal | null {
	const call = toolCalls.find((tc) => tc.name === PROPOSE_FIXED_INCOME_TOOL_NAME);
	if (!call) {
		return null;
	}

	const parsed = fixedIncomeStatementExtractionSchema.safeParse(call.args);
	if (!parsed.success) {
		throw new AiEngineError(
			'Os dados extraídos pelo modelo na chamada de ferramenta não atenderam ao formato esperado.',
			502
		);
	}

	const matchContext = loadFixedIncomeMatchContext(ctx);
	return matchExtractedFixedIncomePositions(
		parsed.data,
		matchContext.existingAssets,
		matchContext.brokers,
		getTodayIsoDate()
	);
}

/**
 * Generate a concise pt-BR assistant message when the AI returns a tool call without prose.
 */
function buildProposalSummaryText(proposal: FixedIncomeImportProposal | null): string {
	if (!proposal) {
		return 'Não foi possível gerar uma resposta.';
	}

	const count = proposal.rows.length;
	if (count === 0) {
		return proposal.skippedNonRfCount > 0
			? `Nenhuma posição de Renda Fixa foi encontrada neste extrato (${proposal.skippedNonRfCount} posição(ões) de outras classes ignoradas).`
			: 'Nenhuma posição de Renda Fixa foi encontrada neste documento.';
	}

	const matchedCount = proposal.rows.filter((row) => row.suggestedAssetId !== null).length;
	const newCount = count - matchedCount;
	const parts = [
		`Extraí ${count} ${count === 1 ? 'posição' : 'posições'} de Renda Fixa (${newCount} ${newCount === 1 ? 'novo' : 'novos'}, ${matchedCount} ${matchedCount === 1 ? 'correspondência sugerida' : 'correspondências sugeridas'}).`
	];

	if (proposal.skippedNonRfCount > 0) {
		parts.push(
			`${proposal.skippedNonRfCount} ${proposal.skippedNonRfCount === 1 ? 'posição de outra classe foi ignorada' : 'posições de outras classes foram ignoradas'}.`
		);
	}

	parts.push('Clique em "Revisar importação" abaixo para conferir as alterações e confirmar.');
	return parts.join(' ');
}
