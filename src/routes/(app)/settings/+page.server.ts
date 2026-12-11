import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { safeParseFormSchema } from '#lib/server/forms';
import { fetchGeminiModels, type GeminiModelOption } from '#lib/server/ai/drivers/gemini/models';
import { getGeminiPreferences, saveGeminiPreferences } from '#lib/server/preferences';
import { toast } from '#lib/server/toast';
import type { Actions, PageServerLoad } from './$types';
import { geminiSettingsFormSchema } from './schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	const gemini = getGeminiPreferences(ctx);

	let models: GeminiModelOption[] = [];
	let modelsError: string | null = null;

	if (gemini.apiKey) {
		const result = await fetchGeminiModels(gemini.apiKey);
		if (result.ok) {
			models = result.models;
		} else {
			modelsError = result.error;
		}
	}

	return {
		gemini,
		models,
		modelsError
	};
};

export const actions: Actions = {
	saveGemini: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(geminiSettingsFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { geminiError: parsed.error });
		}

		saveGeminiPreferences(ctx, {
			apiKey: parsed.data.geminiApiKey,
			model: parsed.data.geminiModel
		});

		return toast('success', 'Preferências do Gemini salvas.');
	}
};
