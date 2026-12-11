import { AiEngineError } from '#lib/server/ai/errors';
import { extractFixedIncomeFromDocument } from '#lib/server/ai/facades/extract-fixed-income';
import { requireUserDb } from '#lib/server/auth/session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	const ctx = requireUserDb(locals);

	let file: File | FormDataEntryValue | null;
	try {
		const formData = await request.formData();
		file = formData.get('document');
		if (!(file instanceof File)) throw 0;
	} catch {
		return Response.json(
			{ ok: false, error: 'Envie um documento válido para extração.' },
			{ status: 400 }
		);
	}

	try {
		const bytes = new Uint8Array(await file.arrayBuffer());
		const proposal = await extractFixedIncomeFromDocument(ctx, {
			filename: file.name || 'documento',
			mimeType: file.type || null,
			bytes
		});
		return Response.json({ ok: true, proposal });
	} catch (err) {
		if (err instanceof AiEngineError) {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		return Response.json(
			{ ok: false, error: 'Erro inesperado ao extrair posições do documento.' },
			{ status: 500 }
		);
	}
};
