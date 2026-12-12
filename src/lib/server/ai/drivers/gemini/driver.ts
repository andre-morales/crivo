/**
 * Gemini AI provider driver wrapping the official `@google/genai` Node SDK.
 */
import { ApiError, type Content, GoogleGenAI, type Part, type Tool } from '@google/genai';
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
	AiToolDeclaration
} from '#lib/server/ai/driver';
import { AiEngineError } from '#lib/server/ai/errors';
import type { UserDb } from '#lib/server/db';
import { getGeminiPreferences } from '#lib/server/preferences';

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
 * Execute a conversational turn against the configured Gemini model.
 */
async function runGeminiChat(config: GeminiConfig, params: AiChatParams): Promise<AiChatResult> {
	const ai = new GoogleGenAI({ apiKey: config.apiKey });
	const tools = toGeminiTools(params.tools);

	try {
		const response = await ai.models.generateContent({
			model: config.model,
			contents: toGeminiContents(params.turns),
			config: {
				systemInstruction: params.systemInstruction,
				...(tools ? { tools } : {})
			}
		});

		const text = response.text?.trim() ?? '';
		const toolCalls: AiToolCall[] = (response.functionCalls ?? [])
			.filter(
				(fc): fc is typeof fc & { name: string } =>
					typeof fc.name === 'string' && fc.name.length > 0
			)
			.map((fc) => ({
				name: fc.name,
				args: fc.args ?? {}
			}));

		if (!text && toolCalls.length === 0) {
			throw new AiEngineError('O Gemini não retornou conteúdo para esta mensagem.', 502);
		}

		return { text, toolCalls };
	} catch (err) {
		if (err instanceof AiEngineError) {
			throw err;
		}
		throw mapGeminiError(err);
	}
}

/**
 * Execute a single-shot Structured Output request against Gemini and validate the
 * returned JSON payload against the provided Zod schema.
 */
async function runGeminiStructured<TSchema extends z.ZodType>(
	config: GeminiConfig,
	params: AiStructuredParams<TSchema>
): Promise<z.output<TSchema>> {
	const ai = new GoogleGenAI({ apiKey: config.apiKey });
	const parts: Part[] = [];
	if (params.document) {
		parts.push(toGeminiPart(params.document));
	}
	parts.push({ text: params.prompt });

	let rawText: string;
	try {
		const response = await ai.models.generateContent({
			model: config.model,
			contents: [{ role: 'user', parts }],
			config: {
				systemInstruction: params.systemInstruction,
				responseMimeType: 'application/json',
				responseJsonSchema: params.jsonSchema
			}
		});
		rawText = response.text?.trim() ?? '';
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
 * Convert provider-agnostic conversation turns into Gemini `Content[]`.
 */
function toGeminiContents(turns: readonly AiConversationTurn[]): Content[] {
	return turns.map((turn) => {
		const parts: Part[] = [];
		if (turn.document) {
			parts.push(toGeminiPart(turn.document));
		}
		parts.push({ text: turn.text });

		return {
			role: turn.role === 'USER' ? 'user' : 'model',
			parts
		};
	});
}

/**
 * Convert a validated document payload into a Gemini multimodal inline `Part`.
 */
function toGeminiPart(doc: AiDocumentInput): Part {
	return {
		inlineData: {
			mimeType: doc.mimeType,
			data: Buffer.from(doc.bytes).toString('base64')
		}
	};
}

/**
 * Convert provider-agnostic tool declarations into Gemini `Tool[]`, or `undefined` if empty.
 */
function toGeminiTools(tools?: readonly AiToolDeclaration[]): Tool[] | undefined {
	if (!tools || tools.length === 0) {
		return undefined;
	}

	return [
		{
			functionDeclarations: tools.map((tool) => ({
				name: tool.name,
				description: tool.description,
				parametersJsonSchema: tool.parametersJsonSchema
			}))
		}
	];
}

/**
 * Translate SDK and HTTP errors from Gemini into concise pt-BR `AiEngineError` instances.
 */
function mapGeminiError(err: unknown): AiEngineError {
	const status = extractErrorStatus(err);

	if (status === 401 || status === 403) {
		return new AiEngineError(
			'Chave de API do Gemini inválida ou sem permissão. Verifique em Configurações.',
			400
		);
	}
	if (status === 404) {
		return new AiEngineError(
			'Modelo Gemini não encontrado. Atualize o modelo selecionado em Configurações.',
			400
		);
	}
	if (status === 429) {
		return new AiEngineError(
			'Limite de requisições do modelo atingido.',
			429
		);
	}
	if (status === 400) {
		return new AiEngineError(
			'Requisição rejeitada pelo servidor de IA. Verifique o modelo e a chave em Configurações.',
			400
		);
	}
	if (status === 503) {
		return new AiEngineError(
			'Modelo muito requisitado no momento. Tente novamente em breve',
			503
		);
	}

	// TODO: Should we log these to a console?
	return new AiEngineError('Não foi possível se comunicar com o Gemini.', 502);
}

/**
 * Extract an HTTP status code from a Gemini `ApiError` or error-like object when available.
 */
function extractErrorStatus(err: unknown): number | null {
	if (err instanceof ApiError) {
		return err.status;
	}
	if (
		typeof err === 'object' &&
		err !== null &&
		'status' in err &&
		typeof err.status === 'number'
	) {
		return err.status;
	}
	return null;
}
