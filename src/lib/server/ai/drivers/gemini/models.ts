/**
 * Realtime Gemini model catalog client and capability filter.
 *
 * Queries the Gemini REST API (`GET /v1beta/models`) and keeps only general-purpose
 * Gemini models that support `generateContent`, tool calling, and document input.
 */
import { z } from 'zod';

const GEMINI_MODELS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_PAGES = 10;

const ALLOWED_MODELS = /gemini-.*|gemma-.*/i;

const rawGeminiModelSchema = z.object({
	name: z.string(),
	displayName: z.string().optional(),
	description: z.string().optional(),
	inputTokenLimit: z.number().optional(),
	outputTokenLimit: z.number().optional(),
	supportedGenerationMethods: z.array(z.string()).optional()
});

const rawGeminiModelsResponseSchema = z.object({
	models: z.array(rawGeminiModelSchema).optional(),
	nextPageToken: z.string().optional()
});

export type RawGeminiModel = z.infer<typeof rawGeminiModelSchema>;

export interface GeminiModelOption {
	id: string;
	displayName: string;
	description: string;
	inputTokenLimit: number | null;
	outputTokenLimit: number | null;
}

export type FetchGeminiModelsResult =
	{ ok: true; models: GeminiModelOption[] } | { ok: false; error: string };


/**
 * Fetch available Gemini models in real time using the provided API key.
 */
export async function fetchGeminiModels(apiKey: string): Promise<FetchGeminiModelsResult> {
	const trimmedKey = apiKey.trim();
	if (!trimmedKey) {
		return { ok: false, error: 'Informe uma chave de API do Gemini para buscar modelos.' };
	}

	const collected: RawGeminiModel[] = [];
	let pageToken: string | undefined;

	try {
		for (let page = 0; page < MAX_PAGES; page += 1) {
			const url = new URL(GEMINI_MODELS_ENDPOINT);
			url.searchParams.set('pageSize', '1000');
			if (pageToken) {
				url.searchParams.set('pageToken', pageToken);
			}

			const response = await fetch(url, {
				method: 'GET',
				headers: {
					'x-goog-api-key': trimmedKey
				},
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
			});

			if (!response.ok) {
				if (response.status === 400 || response.status === 401 || response.status === 403) {
					return { ok: false, error: 'Chave de API do Gemini inválida ou sem permissão.' };
				}
				return {
					ok: false,
					error: `Erro ao consultar modelos do Gemini (HTTP ${response.status}).`
				};
			}

			const payload: unknown = await response.json();
			const parsed = rawGeminiModelsResponseSchema.safeParse(payload);
			if (!parsed.success) {
				return { ok: false, error: 'Resposta inesperada da API de modelos do Gemini.' };
			}

			if (parsed.data.models) {
				collected.push(...parsed.data.models);
			}

			if (!parsed.data.nextPageToken) {
				break;
			}
			pageToken = parsed.data.nextPageToken;
		}
	} catch {
		return { ok: false, error: 'Não foi possível conectar aos servidores do Gemini.' };
	}

	return {
		ok: true,
		models: filterGeminiModels(collected)
	};
}

/**
 * Filter raw Gemini `/v1beta/models` entries to models supporting `generateContent`,
 * tool calling, and document input.
 */
export function filterGeminiModels(rawModels: readonly RawGeminiModel[]): GeminiModelOption[] {
	const filtered: GeminiModelOption[] = [];

	for (const model of rawModels) {
		if (!model.supportedGenerationMethods?.includes('generateContent')) continue;
		
		// Models under 256k input aren't usually for parsing
		if ((model.inputTokenLimit ?? 0) < 256 * 1024) continue;

		const id = model.name.replace(/^models\//, '');
		if (!ALLOWED_MODELS.test(id)) continue;

		const displayName = model.displayName?.trim();
		filtered.push({
			id,
			displayName: displayName && displayName.length > 0 ? displayName : id,
			description: model.description?.trim() ?? '',
			inputTokenLimit: model.inputTokenLimit ?? null,
			outputTokenLimit: model.outputTokenLimit ?? null
		});
	}

	const sorted = filtered.sort((a, b) => b.id.localeCompare(a.id));
	return sorted;
}