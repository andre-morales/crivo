/* eslint-disable camelcase -- @google/genai Interactions API uses snake_case wire properties */
/**
 * Gemini AI provider driver wrapping the official `@google/genai` Interactions API.
 */
import { GoogleGenAI, type Interactions } from '@google/genai';
import type { z } from 'zod';
import type {
	AiChatParams,
	AiChatResult,
	AiConversationTurn,
	AiDocumentInput,
	AiDriver,
	AiProviderStatus,
	AiStructuredParams,
	AiToolCall,
	AiToolDeclaration,
	AiToolResultInput
} from '#lib/server/ai/driver';
import { isGeminiSessionExpiredError, mapGeminiError } from '#lib/server/ai/drivers/gemini/errors';
import { AiEngineError } from '#lib/server/ai/errors';
import type { UserDb } from '#lib/server/db';
import { getGeminiPreferences } from '#lib/server/preferences';

const TEXT_DOCUMENT_MIMES = new Set<string>([
	'text/plain',
	'text/markdown',
	'text/html',
	'text/xml',
	'text/rtf',
	'application/json'
]);

interface GeminiConfig {
	apiKey: string;
	model: string;
}

/**
 * Check whether the current user has configured Gemini credentials and a model.
 */
export function getGeminiStatus(ctx: UserDb): AiProviderStatus {
	const prefs = getGeminiPreferences(ctx);
	const apiKey = prefs.apiKey.trim();
	const model = prefs.model.trim();

	return {
		configured: apiKey.length > 0 && model.length > 0,
		model: model || null
	};
}

/**
 * Create a Gemini-backed `AiDriver` validated against the current user's preferences.
 */
export function createGeminiDriver(ctx: UserDb): AiDriver {
	const config = requireGeminiConfig(ctx);

	return {
		runChat: async (params) => runGeminiChat(config, params),
		runStructured: async (params) => runGeminiStructured(config, params)
	};
}

/**
 * Load and validate the current user's Gemini API key and model from preferences.
 */
function requireGeminiConfig(ctx: UserDb): GeminiConfig {
	const prefs = getGeminiPreferences(ctx);
	const apiKey = prefs.apiKey.trim();
	const model = prefs.model.trim();

	if (!apiKey) {
		throw new AiEngineError(
			'Configure sua chave de API do Gemini em Configurações antes de usar o assistente.',
			400
		);
	}
	if (!model) {
		throw new AiEngineError(
			'Selecione um modelo Gemini em Configurações antes de usar o assistente.',
			400
		);
	}

	return { apiKey, model };
}

/**
 * Execute a conversational turn via `ai.interactions.create` with server-side state chaining
 * (`previous_interaction_id`) and transparent history-replay fallback on session expiry or model switch.
 */
async function runGeminiChat(config: GeminiConfig, params: AiChatParams): Promise<AiChatResult> {
	const ai = new GoogleGenAI({ apiKey: config.apiKey });
	const tools = toInteractionTools(params.tools);
	const canChain = Boolean(params.sessionId && params.sessionModel === config.model);

	try {
		const interaction = canChain
			? await createChainedOrFallbackInteraction(ai, config, params, tools)
			: await createFreshChatInteraction(ai, config, params, tools);

		const text = extractInteractionText(interaction);
		const toolCalls = extractInteractionToolCalls(interaction);

		if (!text && toolCalls.length === 0) {
			throw new AiEngineError('O Gemini não retornou conteúdo para esta mensagem.', 502);
		}

		return {
			text,
			toolCalls,
			sessionId:
				typeof interaction.id === 'string' && interaction.id.length > 0 ? interaction.id : null,
			model: config.model
		};
	} catch (err) {
		if (err instanceof AiEngineError) {
			throw err;
		}
		throw mapGeminiError(err);
	}
}

/**
 * Attempt to continue a stored Gemini interaction chain, falling back once to full SQLite
 * text-history replay only when Gemini indicates the previous interaction expired or is invalid.
 */
async function createChainedOrFallbackInteraction(
	ai: GoogleGenAI,
	config: GeminiConfig,
	params: AiChatParams,
	tools: Interactions.Tool[] | undefined
): Promise<Interactions.Interaction> {
	const steps = buildChainedTurnSteps(params.latestTurn, params.pendingToolResults);

	try {
		return await ai.interactions.create({
			model: config.model,
			store: true,
			previous_interaction_id: params.sessionId ?? undefined,
			system_instruction: params.systemInstruction,
			input: steps,
			...(tools ? { tools } : {})
		});
	} catch (err) {
		if (!isGeminiSessionExpiredError(err)) {
			throw err;
		}
		return createFreshChatInteraction(ai, config, params, tools);
	}
}

/**
 * Seed a fresh stored Gemini interaction from SQLite text history plus the new user turn.
 */
async function createFreshChatInteraction(
	ai: GoogleGenAI,
	config: GeminiConfig,
	params: AiChatParams,
	tools: Interactions.Tool[] | undefined
): Promise<Interactions.Interaction> {
	const steps = buildFallbackHistorySteps(params.history, params.latestTurn);

	return ai.interactions.create({
		model: config.model,
		store: true,
		system_instruction: params.systemInstruction,
		input: steps,
		...(tools ? { tools } : {})
	});
}

/**
 * Execute a stateless single-shot Structured Output request via `ai.interactions.create`
 * (`store: false`) and validate the returned JSON payload against the provided Zod schema.
 */
async function runGeminiStructured<TSchema extends z.ZodType>(
	config: GeminiConfig,
	params: AiStructuredParams<TSchema>
): Promise<z.output<TSchema>> {
	const ai = new GoogleGenAI({ apiKey: config.apiKey });
	const content: Interactions.Content[] = [
		...(params.documents ?? []).map(toInteractionDocumentContent),
		{ type: 'text', text: params.prompt }
	];

	let rawText: string;
	try {
		const interaction = await ai.interactions.create({
			model: config.model,
			store: false,
			system_instruction: params.systemInstruction,
			input: content,
			response_format: params.jsonSchema
		});
		rawText = extractInteractionText(interaction);
	} catch (err) {
		if (err instanceof AiEngineError) {
			throw err;
		}
		throw mapGeminiError(err);
	}

	if (!rawText) {
		throw new AiEngineError('O Gemini não retornou dados estruturados para o documento.', 502);
	}

	let parsedJson: unknown;
	try {
		parsedJson = JSON.parse(rawText);
	} catch {
		throw new AiEngineError('A resposta estruturada do Gemini não é um JSON válido.', 502);
	}

	const validated = params.schema.safeParse(parsedJson);
	if (!validated.success) {
		throw new AiEngineError(
			'Os dados extraídos pelo Gemini não atenderam ao formato esperado.',
			502
		);
	}

	return validated.data;
}

/**
 * Build the `Step[]` input for a chained interaction turn: any resolved `function_result`
 * steps followed by the new `user_input` step.
 */
function buildChainedTurnSteps(
	latestTurn: AiConversationTurn,
	pendingToolResults?: readonly AiToolResultInput[]
): Interactions.Step[] {
	const steps: Interactions.Step[] = [];

	for (const toolResult of pendingToolResults ?? []) {
		steps.push({
			type: 'function_result',
			call_id: toolResult.callId,
			name: toolResult.name,
			result: toolResult.result
		});
	}

	steps.push({
		type: 'user_input',
		content: toInteractionTurnContent(latestTurn)
	});

	return steps;
}

/**
 * Build a full `Step[]` sequence replaying stored SQLite turns plus the latest user turn.
 */
function buildFallbackHistorySteps(
	history: readonly AiConversationTurn[],
	latestTurn: AiConversationTurn
): Interactions.Step[] {
	const steps: Interactions.Step[] = history.map((turn) =>
		turn.role === 'USER'
			? { type: 'user_input', content: toInteractionTurnContent(turn) }
			: { type: 'model_output', content: [{ type: 'text', text: turn.text }] }
	);

	steps.push({
		type: 'user_input',
		content: toInteractionTurnContent(latestTurn)
	});

	return steps;
}

/**
 * Convert a single conversation turn into Interactions API content blocks.
 */
function toInteractionTurnContent(turn: AiConversationTurn): Interactions.Content[] {
	return [
		...(turn.documents ?? []).map(toInteractionDocumentContent),
		{ type: 'text', text: turn.text }
	];
}

/**
 * Map a validated uploaded document into the appropriate Interactions API content block
 * (`image` for raster images, `text` for UTF-8 text documents, `document` for PDF/CSV/Office).
 */
function toInteractionDocumentContent(doc: AiDocumentInput): Interactions.Content {
	if (doc.mimeType.startsWith('image/')) {
		return {
			type: 'image',
			mime_type: doc.mimeType,
			data: Buffer.from(doc.bytes).toString('base64')
		};
	}

	if (TEXT_DOCUMENT_MIMES.has(doc.mimeType)) {
		const decoded = new TextDecoder('utf-8').decode(doc.bytes);
		return {
			type: 'text',
			text: `--- Arquivo: ${doc.filename} ---\n${decoded}`
		};
	}

	return {
		type: 'document',
		mime_type: doc.mimeType,
		data: Buffer.from(doc.bytes).toString('base64')
	};
}

/**
 * Convert provider-agnostic tool declarations into Interactions API function tool definitions.
 */
function toInteractionTools(tools?: readonly AiToolDeclaration[]): Interactions.Tool[] | undefined {
	if (!tools || tools.length === 0) {
		return undefined;
	}

	return tools.map((tool) => ({
		type: 'function',
		name: tool.name,
		description: tool.description,
		parameters: tool.parametersJsonSchema
	}));
}

/**
 * Extract trimmed assistant text from an Interactions API response, checking `output_text`
 * first and falling back to concatenated `model_output` text blocks.
 */
function extractInteractionText(interaction: Interactions.Interaction): string {
	if (typeof interaction.output_text === 'string' && interaction.output_text.trim().length > 0) {
		return interaction.output_text.trim();
	}

	const chunks: string[] = [];
	for (const step of interaction.steps ?? []) {
		if (step.type !== 'model_output') continue;
		for (const item of step.content ?? []) {
			if (item.type === 'text' && item.text.trim().length > 0) {
				chunks.push(item.text.trim());
			}
		}
	}
	return chunks.join('\n').trim();
}

/**
 * Extract normalized `AiToolCall[]` from `function_call` steps in an Interactions API response.
 */
function extractInteractionToolCalls(interaction: Interactions.Interaction): AiToolCall[] {
	const calls: AiToolCall[] = [];
	for (const step of interaction.steps ?? []) {
		if (step.type !== 'function_call') continue;
		if (typeof step.id !== 'string' || step.id.length === 0) continue;
		if (typeof step.name !== 'string' || step.name.length === 0) continue;
		calls.push({
			id: step.id,
			name: step.name,
			args: step.arguments
		});
	}
	return calls;
}
