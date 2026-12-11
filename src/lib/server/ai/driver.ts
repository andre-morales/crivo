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
 * Parameters for a multi-turn conversational AI call with optional tool declarations.
 */
export interface AiChatParams {
	systemInstruction: string;
	turns: readonly AiConversationTurn[];
	tools?: readonly AiToolDeclaration[];
}

/**
 * Normalized response returned by a conversational AI turn.
 */
export interface AiChatResult {
	text: string;
	toolCalls: AiToolCall[];
}

/**
 * Parameters for a single-shot schema-constrained Structured Output extraction call.
 */
export interface AiStructuredParams<TSchema extends z.ZodType> {
	systemInstruction: string;
	prompt: string;
	document?: AiDocumentInput | null;
	schema: TSchema;
	jsonSchema: Record<string, unknown>;
}

/**
 * Single user or assistant turn in a provider-agnostic conversation history.
 */
export interface AiConversationTurn {
	role: 'USER' | 'ASSISTANT';
	text: string;
	document?: AiDocumentInput | null;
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
	name: string;
	args: Record<string, unknown>;
}

/**
 * Validated document payload ready to be forwarded to an AI provider driver.
 */
export interface AiDocumentInput {
	filename: string;
	mimeType: string;
	bytes: Uint8Array;
}
