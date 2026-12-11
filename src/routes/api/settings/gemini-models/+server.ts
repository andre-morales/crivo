import { z } from 'zod';
import { requireUserDb } from '#lib/server/auth/session';
import { fetchGeminiModels } from '#lib/server/ai/drivers/gemini/models';
import { getGeminiPreferences } from '#lib/server/preferences';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	apiKey: z.string().optional()
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const ctx = requireUserDb(locals);

	let rawBody: unknown = {};
	try {
		const text = await request.text();
		if (text.trim()) {
			rawBody = JSON.parse(text);
		}
	} catch {
		return Response.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
	}

	const parsed = bodySchema.safeParse(rawBody);
	if (!parsed.success) {
		return Response.json({ ok: false, error: 'Parâmetros inválidos.' }, { status: 400 });
	}

	const submittedKey = parsed.data.apiKey?.trim();
	const apiKey =
		submittedKey && submittedKey.length > 0 ? submittedKey : getGeminiPreferences(ctx).apiKey;
	const result = await fetchGeminiModels(apiKey);
	if (!result.ok) {
		return Response.json(result, { status: 400 });
	}

	return Response.json({ ok: true, models: result.models });
};
