/**
 * Conversational AI façade backed by Function Calling, stateful provider sessions,
 * and SQLite thread persistence.
 */
import {
	FIXED_INCOME_IMPORT_JSON_SCHEMA,
	type FixedIncomeImportProposal,
	fixedIncomeStatementExtractionSchema
} from '#lib/ai/fixed-income-import-schema';
import { matchExtractedFixedIncomePositions } from '#lib/ai/fixed-income-matcher';
import type {
	AiMessageAttachment,
	AiMessageProposal,
	AiMessageProposalResult,
	AiProposalStatus
} from '#lib/ai/messages';
import { runAiChat } from '#lib/server/ai/client';
import {
	type AiChatMessage,
	type AiConversationSummary,
	type AiPendingToolCall,
	getConversation,
	persistChatExchange
} from '#lib/server/ai/conversations';
import { type RawDocumentInput, validateDocuments } from '#lib/server/ai/documents';
import type {
	AiConversationTurn,
	AiToolCall,
	AiToolDeclaration,
	AiToolResultInput
} from '#lib/server/ai/driver';
import { AiEngineError } from '#lib/server/ai/errors';
import { ASSISTANT_CHAT_SYSTEM_PROMPT } from '#lib/server/ai/prompts';
import type { UserDb } from '#lib/server/db';
import { loadFixedIncomeMatchContext } from '#lib/server/portfolio/import-fixed-income';
import { getTodayIsoDate } from '#lib/utils/date';

const PROPOSE_FIXED_INCOME_TOOL_NAME = 'propose_fixed_income_positions';
const DEFAULT_SINGLE_DOCUMENT_USER_MESSAGE = 'Extraia as posições de Renda Fixa deste documento.';
const DEFAULT_MULTI_DOCUMENT_USER_MESSAGE = 'Extraia as posições de Renda Fixa destes documentos.';

const PROPOSE_FIXED_INCOME_DECLARATION: AiToolDeclaration = {
	name: PROPOSE_FIXED_INCOME_TOOL_NAME,
	description:
		'Propõe posições de Renda Fixa extraídas de um ou mais documentos de extrato de posições para revisão e confirmação do usuário antes de gravar no banco de dados.',
	parametersJsonSchema: FIXED_INCOME_IMPORT_JSON_SCHEMA
};

/**
 * Payload accepted by `sendChatMessage`.
 */
export interface SendChatMessageInput {
	conversationId: number | null;
	message: string;
	documents?: readonly RawDocumentInput[];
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
	const rawDocuments = input.documents ?? [];

	if (!trimmedMessage && rawDocuments.length === 0) {
		throw new AiEngineError('Digite uma mensagem ou anexe um documento antes de enviar.', 400);
	}

	const documents = validateDocuments(rawDocuments);

	let historyMessages: AiChatMessage[] = [];
	let sessionId: string | null = null;
	let sessionModel: string | null = null;
	let pendingToolCalls: AiPendingToolCall[] = [];

	if (input.conversationId !== null) {
		const existing = getConversation(ctx, input.conversationId);
		if (!existing) {
			throw new AiEngineError('Conversa não encontrada.', 404);
		}
		historyMessages = existing.messages;
		sessionId = existing.sessionId;
		sessionModel = existing.sessionModel;
		pendingToolCalls = existing.pendingToolCalls;
	}

	const defaultDocPrompt =
		documents.length > 1
			? DEFAULT_MULTI_DOCUMENT_USER_MESSAGE
			: DEFAULT_SINGLE_DOCUMENT_USER_MESSAGE;
	const effectivePrompt = trimmedMessage || defaultDocPrompt;
	const history = buildHistoryTurns(historyMessages);
	const pendingToolResults = resolvePendingToolResults(historyMessages, pendingToolCalls);

	const response = await runAiChat(ctx, {
		systemInstruction: ASSISTANT_CHAT_SYSTEM_PROMPT,
		latestTurn: {
			role: 'USER',
			text: effectivePrompt,
			documents
		},
		history,
		sessionId,
		sessionModel,
		pendingToolResults,
		tools: [PROPOSE_FIXED_INCOME_DECLARATION]
	});

	const fixedIncomeProposal = resolveFixedIncomeProposal(ctx, response.toolCalls);
	const assistantProposal: AiMessageProposal | null = fixedIncomeProposal
		? { kind: 'fixed_income_import', data: fixedIncomeProposal }
		: null;
	const assistantContent = response.text || buildProposalSummaryText(fixedIncomeProposal);

	const userAttachments: AiMessageAttachment[] = documents.map((doc) => ({
		filename: doc.filename,
		mimeType: doc.mimeType,
		sizeBytes: doc.bytes.byteLength
	}));

	return persistChatExchange(ctx, {
		conversationId: input.conversationId,
		userContent: trimmedMessage || buildAttachmentsFallbackContent(userAttachments),
		assistantContent,
		userAttachments,
		assistantProposal,
		fallbackTitle: userAttachments.at(0)?.filename,
		providerSessionId: response.sessionId,
		providerSessionModel: response.model,
		pendingToolCalls: response.toolCalls.map((call) => ({ id: call.id, name: call.name }))
	});
}

/**
 * Convert stored SQLite messages into fallback text history turns carrying compact summaries
 * for previous document uploads and proposal outcomes.
 */
function buildHistoryTurns(history: readonly AiChatMessage[]): AiConversationTurn[] {
	return history.map((msg) => ({
		role: msg.role,
		text: formatHistoricalMessageText(msg)
	}));
}

/**
 * Resolve pending provider tool calls into `AiToolResultInput[]` reflecting each proposal's
 * current SQLite status (`CONFIRMED`, `DISMISSED`, or `PENDING`).
 */
function resolvePendingToolResults(
	messages: readonly AiChatMessage[],
	pendingToolCalls: readonly AiPendingToolCall[]
): AiToolResultInput[] {
	if (pendingToolCalls.length === 0) {
		return [];
	}

	const byId = new Map(messages.map((msg) => [msg.id, msg]));
	return pendingToolCalls.map((call) => {
		const msg = byId.get(call.messageId);
		return {
			callId: call.id,
			name: call.name,
			result: buildToolResultPayload(msg)
		};
	});
}

/**
 * Build a compact JSON-serializable tool result summarizing the user's decision on a staged proposal.
 */
function buildToolResultPayload(msg: AiChatMessage | undefined): Record<string, unknown> {
	if (msg?.proposalStatus === 'CONFIRMED') {
		if (msg.proposalResult?.kind === 'fixed_income_import') {
			const { created, updated, skipped, warnings } = msg.proposalResult.data;
			return { status: 'CONFIRMED', created, updated, skipped, warnings };
		}
		return { status: 'CONFIRMED' };
	}
	if (msg?.proposalStatus === 'DISMISSED') {
		return { status: 'DISMISSED' };
	}
	return { status: 'PENDING' };
}

/**
 * Format a persisted message with lightweight metadata notes so fallback history replays
 * retain awareness of previous document uploads and import proposal outcomes.
 */
function formatHistoricalMessageText(msg: AiChatMessage): string {
	const segments: string[] = [msg.content];
	if (msg.attachments.length > 0) {
		const names = msg.attachments.map((att) => att.filename).join(', ');
		const label =
			msg.attachments.length === 1
				? 'Anexo enviado anteriormente'
				: 'Anexos enviados anteriormente';
		segments.push(`[${label}: ${names}]`);
	}
	if (msg.proposal) {
		segments.push(formatProposalHistoryNote(msg.proposal, msg.proposalStatus, msg.proposalResult));
	}
	return segments.join('\n');
}

/**
 * Summarize a persisted proposal envelope and its resolution outcome for fallback history context.
 */
function formatProposalHistoryNote(
	proposal: AiMessageProposal,
	status: AiProposalStatus | null,
	result: AiMessageProposalResult | null
): string {
	const effectiveStatus = status ?? 'PENDING';
	const outcomeSuffix =
		effectiveStatus === 'CONFIRMED' && result?.kind === 'fixed_income_import'
			? ` (${result.data.created} criado(s), ${result.data.updated} atualizado(s), ${result.data.skipped} ignorado(s))`
			: '';

	switch (proposal.kind) {
		case 'fixed_income_import':
			return `[Proposta de importação de ${proposal.data.rows.length} ativo(s) de Renda Fixa — status: ${effectiveStatus}${outcomeSuffix}]`;
		case 'unknown':
			return `[Proposta — status: ${effectiveStatus}${outcomeSuffix}]`;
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

/**
 * Build a concise pt-BR user bubble label when files are sent without accompanying text.
 */
function buildAttachmentsFallbackContent(attachments: readonly AiMessageAttachment[]): string {
	const names = attachments.map((att) => att.filename).join(', ');
	return attachments.length === 1 ? `Documento anexado: ${names}` : `Documentos anexados: ${names}`;
}
