/**
 * Tenant-scoped SQLite persistence for AI assistant conversations, messages,
 * attachment metadata, and generic structured message proposals.
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type {
	AiMessageAttachment,
	AiMessageProposal,
	AiMessageProposalKind,
	AiMessageProposalResult,
	AiProposalStatus
} from '#lib/ai/messages';
import { AiEngineError } from '#lib/server/ai/errors';
import type { UserDb } from '#lib/server/db';
import { aiConversations, type AiMessageRole, aiMessages } from '#lib/server/db/schema';

const DEFAULT_CONVERSATION_TITLE = 'Nova conversa';
const MAX_TITLE_LENGTH = 60;

const pendingToolCallsSchema = z.array(
	z.object({
		id: z.string().min(1),
		name: z.string().min(1),
		messageId: z.number().int().positive()
	})
);

/**
 * Full conversation record together with its chronological message list and provider session state.
 */
export interface AiConversation {
	conversation: AiConversationSummary;
	messages: AiChatMessage[];
	sessionId: string | null;
	sessionModel: string | null;
	pendingToolCalls: AiPendingToolCall[];
}

/**
 * Lightweight conversation list entry rendered in the assistant thread sidebar.
 */
export interface AiConversationSummary {
	id: number;
	title: string;
	createdAt: string;
	updatedAt: string;
}

/**
 * Pending provider tool call awaiting lazy `function_result` acknowledgement on the next user turn.
 */
export interface AiPendingToolCall {
	id: string;
	name: string;
	messageId: number;
}

/**
 * Single persisted chat message belonging to an AI conversation.
 */
export interface AiChatMessage {
	id: number;
	conversationId: number;
	role: AiMessageRole;
	content: string;
	attachments: AiMessageAttachment[];
	proposal: AiMessageProposal | null;
	proposalStatus: AiProposalStatus | null;
	proposalResult: AiMessageProposalResult | null;
	createdAt: string;
}

interface RawMessageRow {
	id: number;
	conversationId: number;
	role: AiMessageRole;
	content: string;
	attachmentsJson: string | null;
	proposalJson: string | null;
	proposalStatus: AiProposalStatus | null;
	proposalResultJson: string | null;
	createdAt: string;
}

const MESSAGE_SELECT_COLUMNS = {
	id: aiMessages.id,
	conversationId: aiMessages.conversationId,
	role: aiMessages.role,
	content: aiMessages.content,
	attachmentsJson: aiMessages.attachmentsJson,
	proposalJson: aiMessages.proposalJson,
	proposalStatus: aiMessages.proposalStatus,
	proposalResultJson: aiMessages.proposalResultJson,
	createdAt: aiMessages.createdAt
};

/**
 * List all conversations owned by the current user, most recently updated first.
 */
export function listConversations(ctx: UserDb): AiConversationSummary[] {
	return ctx.db
		.select({
			id: aiConversations.id,
			title: aiConversations.title,
			createdAt: aiConversations.createdAt,
			updatedAt: aiConversations.updatedAt
		})
		.from(aiConversations)
		.where(eq(aiConversations.userId, ctx.userId))
		.orderBy(desc(aiConversations.updatedAt), desc(aiConversations.id))
		.all();
}

/**
 * Load a single tenant-owned conversation, its messages, and its provider session state.
 */
export function getConversation(ctx: UserDb, conversationId: number): AiConversation | null {
	const row = ctx.db
		.select({
			id: aiConversations.id,
			title: aiConversations.title,
			providerSessionId: aiConversations.providerSessionId,
			providerSessionModel: aiConversations.providerSessionModel,
			pendingToolCallsJson: aiConversations.pendingToolCallsJson,
			createdAt: aiConversations.createdAt,
			updatedAt: aiConversations.updatedAt
		})
		.from(aiConversations)
		.where(and(eq(aiConversations.id, conversationId), eq(aiConversations.userId, ctx.userId)))
		.get();

	if (!row) {
		return null;
	}

	const messages = ctx.db
		.select(MESSAGE_SELECT_COLUMNS)
		.from(aiMessages)
		.where(eq(aiMessages.conversationId, row.id))
		.orderBy(asc(aiMessages.id))
		.all();

	return {
		conversation: {
			id: row.id,
			title: row.title,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt
		},
		messages: messages.map(toAiChatMessage),
		sessionId: row.providerSessionId,
		sessionModel: row.providerSessionModel,
		pendingToolCalls: parsePendingToolCalls(row.pendingToolCallsJson)
	};
}

/**
 * Delete a conversation owned by the current user (cascading to its messages).
 */
export function deleteConversation(ctx: UserDb, conversationId: number): boolean {
	const result = ctx.db
		.delete(aiConversations)
		.where(and(eq(aiConversations.id, conversationId), eq(aiConversations.userId, ctx.userId)))
		.run();

	return result.changes > 0;
}

/**
 * Atomically persist a user + assistant message pair, creating a new conversation when
 * `conversationId` is `null` or updating an existing tenant-owned conversation's timestamp.
 */
export function persistChatExchange(
	ctx: UserDb,
	params: {
		conversationId: number | null;
		userContent: string;
		assistantContent: string;
		userAttachments?: readonly AiMessageAttachment[];
		assistantProposal?: AiMessageProposal | null;
		fallbackTitle?: string;
		providerSessionId?: string | null;
		providerSessionModel?: string | null;
		pendingToolCalls?: ReadonlyArray<{ id: string; name: string }>;
	}
): {
	conversation: AiConversationSummary;
	userMessage: AiChatMessage;
	assistantMessage: AiChatMessage;
} {
	const now = new Date().toISOString();
	const titleSource = params.userContent.trim() || (params.fallbackTitle ?? '');
	const attachmentsJson =
		params.userAttachments && params.userAttachments.length > 0
			? JSON.stringify(params.userAttachments)
			: null;
	const proposalJson = params.assistantProposal ? JSON.stringify(params.assistantProposal) : null;
	const proposalStatus: AiProposalStatus | null = params.assistantProposal ? 'PENDING' : null;
	const providerSessionId = params.providerSessionId ?? null;
	const providerSessionModel = providerSessionId ? (params.providerSessionModel ?? null) : null;

	return ctx.db.transaction((tx) => {
		let conversation: AiConversationSummary;

		if (params.conversationId === null) {
			conversation = tx
				.insert(aiConversations)
				.values({
					userId: ctx.userId,
					title: deriveConversationTitle(titleSource),
					providerSessionId,
					providerSessionModel,
					createdAt: now,
					updatedAt: now
				})
				.returning({
					id: aiConversations.id,
					title: aiConversations.title,
					createdAt: aiConversations.createdAt,
					updatedAt: aiConversations.updatedAt
				})
				.get();
		} else {
			const existing = tx
				.select({
					id: aiConversations.id,
					title: aiConversations.title,
					createdAt: aiConversations.createdAt,
					updatedAt: aiConversations.updatedAt
				})
				.from(aiConversations)
				.where(
					and(eq(aiConversations.id, params.conversationId), eq(aiConversations.userId, ctx.userId))
				)
				.get();

			if (!existing) {
				throw new Error('Conversa não encontrada.');
			}

			const nextTitle =
				existing.title === DEFAULT_CONVERSATION_TITLE
					? deriveConversationTitle(titleSource)
					: existing.title;

			conversation = tx
				.update(aiConversations)
				.set({
					title: nextTitle,
					providerSessionId,
					providerSessionModel,
					updatedAt: now
				})
				.where(eq(aiConversations.id, existing.id))
				.returning({
					id: aiConversations.id,
					title: aiConversations.title,
					createdAt: aiConversations.createdAt,
					updatedAt: aiConversations.updatedAt
				})
				.get();
		}

		const userRow = tx
			.insert(aiMessages)
			.values({
				conversationId: conversation.id,
				role: 'USER',
				content: params.userContent,
				attachmentsJson,
				createdAt: now
			})
			.returning(MESSAGE_SELECT_COLUMNS)
			.get();

		const assistantRow = tx
			.insert(aiMessages)
			.values({
				conversationId: conversation.id,
				role: 'ASSISTANT',
				content: params.assistantContent,
				proposalJson,
				proposalStatus,
				createdAt: now
			})
			.returning(MESSAGE_SELECT_COLUMNS)
			.get();

		const pendingEntries: AiPendingToolCall[] = (params.pendingToolCalls ?? []).map((call) => ({
			id: call.id,
			name: call.name,
			messageId: assistantRow.id
		}));
		tx.update(aiConversations)
			.set({
				pendingToolCallsJson: pendingEntries.length > 0 ? JSON.stringify(pendingEntries) : null
			})
			.where(eq(aiConversations.id, conversation.id))
			.run();

		return {
			conversation,
			userMessage: toAiChatMessage(userRow),
			assistantMessage: toAiChatMessage(assistantRow)
		};
	});
}

/**
 * Verify that `messageId` belongs to the current user and carries a `PENDING` proposal
 * (optionally asserting a specific proposal `kind`).
 */
export function assertPendingProposalMessage(
	ctx: UserDb,
	messageId: number,
	expectedKind?: AiMessageProposalKind
): void {
	const row = ctx.db
		.select({
			id: aiMessages.id,
			proposalJson: aiMessages.proposalJson,
			proposalStatus: aiMessages.proposalStatus
		})
		.from(aiMessages)
		.innerJoin(aiConversations, eq(aiMessages.conversationId, aiConversations.id))
		.where(and(eq(aiMessages.id, messageId), eq(aiConversations.userId, ctx.userId)))
		.get();

	const proposal = parseOptionalJson(row?.proposalJson ?? null) as AiMessageProposal | null;
	if (!proposal) {
		throw new AiEngineError('Proposta não encontrada.', 404);
	}
	if (expectedKind && proposal.kind !== expectedKind) {
		throw new AiEngineError('Tipo de proposta incompatível.', 409);
	}
	if (row?.proposalStatus !== 'PENDING') {
		throw new AiEngineError('Esta proposta já foi processada.', 409);
	}
}

/**
 * Transition a tenant-owned `PENDING` proposal message to `CONFIRMED` or `DISMISSED`.
 */
export function updateMessageProposalStatus(
	ctx: UserDb,
	messageId: number,
	nextStatus: Exclude<AiProposalStatus, 'PENDING'>,
	result: AiMessageProposalResult | null = null,
	expectedKind?: AiMessageProposalKind
): AiChatMessage {
	assertPendingProposalMessage(ctx, messageId, expectedKind);

	const updated = ctx.db
		.update(aiMessages)
		.set({
			proposalStatus: nextStatus,
			proposalResultJson: result ? JSON.stringify(result) : null
		})
		.where(eq(aiMessages.id, messageId))
		.returning(MESSAGE_SELECT_COLUMNS)
		.get();

	return toAiChatMessage(updated);
}

/**
 * Map a raw SQLite `ai_messages` row into a typed `AiChatMessage` DTO.
 */
function toAiChatMessage(row: RawMessageRow): AiChatMessage {
	return {
		id: row.id,
		conversationId: row.conversationId,
		role: row.role,
		content: row.content,
		attachments: (parseOptionalJson(row.attachmentsJson) as AiMessageAttachment[] | null) ?? [],
		proposal: parseOptionalJson(row.proposalJson) as AiMessageProposal | null,
		proposalStatus: row.proposalStatus,
		proposalResult: parseOptionalJson(row.proposalResultJson) as AiMessageProposalResult | null,
		createdAt: row.createdAt
	};
}

/**
 * Parse persisted pending tool calls safely via Zod, returning an empty list if malformed.
 */
function parsePendingToolCalls(raw: string | null): AiPendingToolCall[] {
	const parsed = pendingToolCallsSchema.safeParse(parseOptionalJson(raw));
	return parsed.success ? parsed.data : [];
}

/**
 * Parse a nullable JSON column safely, returning `null` if blank or malformed.
 */
function parseOptionalJson(raw: string | null): unknown {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as unknown;
	} catch {
		return null;
	}
}

/**
 * Derive a concise single-line thread title from the user's opening message or filename.
 */
function deriveConversationTitle(rawText: string): string {
	const collapsed = rawText.replace(/\s+/g, ' ').trim();
	if (!collapsed) {
		return DEFAULT_CONVERSATION_TITLE;
	}
	if (collapsed.length <= MAX_TITLE_LENGTH) {
		return collapsed;
	}
	return `${collapsed.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}
