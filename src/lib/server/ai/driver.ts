/**
 * Provider-agnostic AI driver contract and normalized request/response types.
 */
import type { z } from 'zod';

/**
 * Provider driver interface implemented by concrete AI backends.
 */
export interface AiDriver {
	runChat: (params: AiChatParams) => Promise<AiChatResult>;
	runStructured: <TSchema extends z.ZodType>(
		params: AiStructuredParams<TSchema>
	) => Promise<z.output<TSchema>>;
}

/**
 * Configuration readiness snapshot surfaced to the assistant UI.
 */
export interface AiProviderStatus {
	configured: boolean;
	model: string | null;
}

/**
 * Parameters for a stateful or history-backed conversational AI turn with optional tool declarations.
 */
export interface AiChatParams {
	systemInstruction: string;
	latestTurn: AiConversationTurn;
	history: readonly AiConversationTurn[];
	sessionId?: string | null;
	sessionModel?: string | null;
	pendingToolResults?: readonly AiToolResultInput[];
	tools?: readonly AiToolDeclaration[];
}

/**
 * Normalized response returned by a conversational AI turn, including updated session state.
 */
export interface AiChatResult {
	text: string;
	toolCalls: AiToolCall[];
	sessionId: string | null;
	model: string;
}

/**
 * Parameters for a single-shot schema-constrained Structured Output extraction call.
 */
export interface AiStructuredParams<TSchema extends z.ZodType> {
	systemInstruction: string;
	prompt: string;
	documents?: readonly AiDocumentInput[];
	schema: TSchema;
	jsonSchema: Record<string, unknown>;
}

/**
 * Single user or assistant turn in a provider-agnostic conversation history.
 */
export interface AiConversationTurn {
	role: 'USER' | 'ASSISTANT';
	text: string;
	documents?: readonly AiDocumentInput[];
}

/**
 * Provider-agnostic function-calling tool declaration backed by JSON Schema.
 */
export interface AiToolDeclaration {
	name: string;
	description: string;
	parametersJsonSchema: Record<string, unknown>;
}

/**
 * Normalized tool invocation emitted by an AI model during a chat turn.
 */
export interface AiToolCall {
	id: string;
	name: string;
	args: Record<string, unknown>;
}

/**
 * Normalized tool execution result fed back to a stateful provider session on the next turn.
 */
export interface AiToolResultInput {
	callId: string;
	name: string;
	result: Record<string, unknown>;
}

/**
 * Validated document payload ready to be forwarded to an AI provider driver.
 */
export interface AiDocumentInput {
	filename: string;
	mimeType: string;
	bytes: Uint8Array;
}
