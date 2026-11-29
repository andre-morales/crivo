import { z } from 'zod';
import { requireUserDb } from '#lib/server/auth/session';
import { setUiState } from '#lib/server/ui-state';
import { isUiStateKey } from '#lib/utils/ui-state';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	key: z.string(),
	value: z.unknown()
});

export const PUT: RequestHandler = async ({ locals, request }) => {
	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return Response.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
	}

	const parsed = bodySchema.safeParse(rawBody);
	if (!parsed.success || !isUiStateKey(parsed.data.key)) {
		return Response.json(
			{ ok: false, error: 'Chave de estado de interface inválida.' },
			{ status: 400 }
		);
	}

	const result = setUiState(requireUserDb(locals), parsed.data.key, parsed.data.value);
	if (!result.ok) {
		return Response.json(result, { status: 400 });
	}

	return Response.json({ ok: true, value: result.value });
};
