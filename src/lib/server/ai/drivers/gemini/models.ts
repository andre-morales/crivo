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

const EXCLUDED_MODEL_PATTERNS =
	/(?:^gemini-1\.0\b|^gemini-pro(?:-vision)?$|image|imagen|veo|video|tts|audio|robotics|computer-use|embedding|deep-research|nano-banana)/i;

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
 * Filter raw Gemini `/v1beta/models` entries to models supporting `generateContent`,
 * tool calling, and document input (excluding image/video/audio/TTS/embedding/legacy 1.0 models).
 */
export function filterGeminiModels(rawModels: readonly RawGeminiModel[]): GeminiModelOption[] {
	const seen = new Set<string>();
	const filtered: GeminiModelOption[] = [];

	for (const model of rawModels) {
		const methods = model.supportedGenerationMethods ?? [];
		if (!methods.includes('generateContent')) {
			continue;
		}

		const id = model.name.replace(/^models\//, '');
		if (!id.startsWith('gemini-') || EXCLUDED_MODEL_PATTERNS.test(id)) {
			continue;
		}
		if (seen.has(id)) {
			continue;
		}
		seen.add(id);

		const displayName = model.displayName?.trim();
		filtered.push({
			id,
			displayName: displayName && displayName.length > 0 ? displayName : id,
			description: model.description?.trim() ?? '',
			inputTokenLimit: model.inputTokenLimit ?? null,
			outputTokenLimit: model.outputTokenLimit ?? null
		});
	}

	return filtered.sort((a, b) => b.id.localeCompare(a.id));
}

/**
 * Fetch available Gemini models in real time using the provided API key.
 */
export async function fetchGeminiModels(
	apiKey: string,
	fetchImpl: typeof fetch = fetch
): Promise<FetchGeminiModelsResult> {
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

			const response = await fetchImpl(url, {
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
