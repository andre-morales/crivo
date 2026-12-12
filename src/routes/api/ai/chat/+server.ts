import { z } from 'zod';
import { filesToRawDocuments, type RawDocumentInput } from '#lib/server/ai/documents';
import { AiEngineError, aiErrorResponse } from '#lib/server/ai/errors';
import { sendChatMessage } from '#lib/server/ai/facades/chat';
import { requireUserDb } from '#lib/server/auth/session';
import type { RequestHandler } from './$types';

const chatBodySchema = z.object({
	conversationId: z.number().int().positive().nullable().optional(),
	message: z.string()
});

interface ParsedChatRequest {
	conversationId: number | null;
	message: string;
	documents: RawDocumentInput[];
}

export const POST: RequestHandler = async ({ locals, request }) => {
	const ctx = requireUserDb(locals);

	let parsed: ParsedChatRequest;
	try {
		parsed = await parseChatRequest(request);
	} catch (err) {
		return aiErrorResponse(err, 'Parâmetros inválidos.', 400);
	}

	try {
		const result = await sendChatMessage(ctx, parsed);
		return Response.json({ ok: true, ...result });
	} catch (err) {
		return aiErrorResponse(err, 'Erro inesperado ao processar sua mensagem.');
	}
};

/**
 * Parse either a `multipart/form-data` (optional document + message) or JSON chat payload.
 */
async function parseChatRequest(request: Request): Promise<ParsedChatRequest> {
	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.includes('multipart/form-data')) {
		return parseMultipartChatRequest(request);
	}
	return parseJsonChatRequest(request);
}

/**
 * Parse a `multipart/form-data` chat request containing `message`, optional `conversationId`,
 * and optional `document` file upload.
 */
async function parseMultipartChatRequest(request: Request): Promise<ParsedChatRequest> {
	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		throw new AiEngineError('Formulário inválido.', 400);
	}

	const rawConversationId = formData.get('conversationId');
	let conversationId: number | null = null;
	if (typeof rawConversationId === 'string' && rawConversationId.trim().length > 0) {
		const num = Number(rawConversationId);
		if (!Number.isInteger(num) || num <= 0) {
			throw new AiEngineError('Conversa inválida.', 400);
		}
		conversationId = num;
	}

	const rawMessage = formData.get('message');
	const message = typeof rawMessage === 'string' ? rawMessage : '';

	const files = formData
		.getAll('document')
		.filter(
			(entry): entry is File =>
				entry instanceof File && (entry.size > 0 || entry.name.trim().length > 0)
		);
	const documents = await filesToRawDocuments(files);

	return { conversationId, message, documents };
}

/**
 * Parse a standard JSON chat request containing `message` and optional `conversationId`.
 */
async function parseJsonChatRequest(request: Request): Promise<ParsedChatRequest> {
	try {
		const rawBody = (await request.json()) as unknown;
		const parsed = chatBodySchema.safeParse(rawBody);
		if (!parsed.success) throw 0;

		return {
			conversationId: parsed.data.conversationId ?? null,
			message: parsed.data.message,
			documents: []
		};
	} catch {
		throw new AiEngineError('Parâmetros inválidos.', 400);
	}
}
