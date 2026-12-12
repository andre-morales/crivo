import { filesToRawDocuments } from '#lib/server/ai/documents';
import { aiErrorResponse } from '#lib/server/ai/errors';
import { extractFixedIncomeFromDocuments } from '#lib/server/ai/facades/extract-fixed-income';
import { requireUserDb } from '#lib/server/auth/session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	const ctx = requireUserDb(locals);

	let files: File[];
	try {
		const formData = await request.formData();
		files = formData
			.getAll('document')
			.filter(
				(entry): entry is File =>
					entry instanceof File && (entry.size > 0 || entry.name.trim().length > 0)
			);
		if (files.length === 0) throw 0;
	} catch {
		return Response.json(
			{ ok: false, error: 'Envie ao menos um documento válido para extração.' },
			{ status: 400 }
		);
	}

	try {
		const proposal = await extractFixedIncomeFromDocuments(ctx, await filesToRawDocuments(files));
		return Response.json({ ok: true, proposal });
	} catch (err) {
		return aiErrorResponse(err, 'Erro inesperado ao extrair posições dos documentos.');
	}
};
