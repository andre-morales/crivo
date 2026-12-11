import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGeminiModels, filterGeminiModels, type RawGeminiModel } from './models';

describe('filterGeminiModels', () => {
	it('keeps only Gemini models supporting generateContent, tool calling, and document input', () => {
		const raw: RawGeminiModel[] = [
			{
				name: 'models/gemini-2.5-flash',
				displayName: 'Gemini 2.5 Flash',
				supportedGenerationMethods: ['generateContent', 'countTokens']
			},
			{
				name: 'models/gemini-2.5-pro',
				displayName: 'Gemini 2.5 Pro',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-2.5-flash-image',
				displayName: 'Gemini 2.5 Flash Image',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-2.5-flash-preview-tts',
				displayName: 'Gemini 2.5 Flash TTS',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-2.5-flash-native-audio-preview',
				displayName: 'Gemini 2.5 Flash Native Audio',
				supportedGenerationMethods: ['bidiGenerateContent']
			},
			{
				name: 'models/imagen-3.0-generate-002',
				displayName: 'Imagen 3',
				supportedGenerationMethods: ['predict']
			},
			{
				name: 'models/veo-2.0-generate-001',
				displayName: 'Veo 2',
				supportedGenerationMethods: ['predictLongRunning']
			},
			{
				name: 'models/gemini-embedding-001',
				displayName: 'Gemini Embedding',
				supportedGenerationMethods: ['embedContent']
			},
			{
				name: 'models/gemma-3-27b-it',
				displayName: 'Gemma 3 27B',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-1.0-pro',
				displayName: 'Gemini 1.0 Pro',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-robotics-er-1.5-preview',
				displayName: 'Gemini Robotics',
				supportedGenerationMethods: ['generateContent']
			},
			{
				name: 'models/gemini-2.5-flash',
				displayName: 'Duplicate',
				supportedGenerationMethods: ['generateContent']
			}
		];

		const filtered = filterGeminiModels(raw);
		expect(filtered.map((m) => m.id)).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash']);
	});
});

describe('fetchGeminiModels', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('returns an error when API key is blank', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		const res = await fetchGeminiModels('   ');
		expect(res.ok).toBe(false);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('paginates and filters models from the Gemini API', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
			expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
			let url: string;
			if (input instanceof URL) {
				url = input.href;
			} else if (typeof input === 'string') {
				url = input;
			} else {
				url = input.url;
			}
			if (!url.includes('pageToken=page2')) {
				return Response.json({
					models: [
						{
							name: 'models/gemini-2.0-flash',
							displayName: 'Gemini 2.0 Flash',
							supportedGenerationMethods: ['generateContent']
						}
					],
					nextPageToken: 'page2'
				});
			}
			return Response.json({
				models: [
					{
						name: 'models/gemini-2.5-flash',
						displayName: 'Gemini 2.5 Flash',
						supportedGenerationMethods: ['generateContent']
					},
					{
						name: 'models/gemini-2.5-flash-image',
						displayName: 'Gemini 2.5 Flash Image',
						supportedGenerationMethods: ['generateContent']
					}
				]
			});
		});

		const res = await fetchGeminiModels('test-key');
		expect(fetchSpy).toHaveBeenCalledTimes(2);
		expect(res).toEqual({
			ok: true,
			models: [
				{
					id: 'gemini-2.5-flash',
					displayName: 'Gemini 2.5 Flash',
					description: '',
					inputTokenLimit: null,
					outputTokenLimit: null
				},
				{
					id: 'gemini-2.0-flash',
					displayName: 'Gemini 2.0 Flash',
					description: '',
					inputTokenLimit: null,
					outputTokenLimit: null
				}
			]
		});
	});

	it('reports invalid key on 401/403 responses', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response('Unauthorized', { status: 401 })
		);
		const res = await fetchGeminiModels('bad-key');
		expect(res.ok).toBe(false);
	});
});
