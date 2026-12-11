import { z } from 'zod';
import type { RawDocumentInput } from '#lib/server/ai/documents';
import { AiEngineError } from '#lib/server/ai/errors';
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
	document: RawDocumentInput | null;
}

export const POST: RequestHandler = async ({ locals, request }) => {
	const ctx = requireUserDb(locals);

	let parsed: ParsedChatRequest;
	try {
		parsed = await parseChatRequest(request);
	} catch (err) {
		if (err instanceof AiEngineError) {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		return Response.json({ ok: false, error: 'Parâmetros inválidos.' }, { status: 400 });
	}

	try {
		const result = await sendChatMessage(ctx, parsed);
		return Response.json({ ok: true, ...result });
	} catch (err) {
		if (err instanceof AiEngineError) {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		return Response.json(
			{ ok: false, error: 'Erro inesperado ao processar sua mensagem.' },
			{ status: 500 }
		);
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

	const rawFile = formData.get('document');
	let document: RawDocumentInput | null = null;
	if (rawFile instanceof File && (rawFile.size > 0 || rawFile.name.trim().length > 0)) {
		document = {
			filename: rawFile.name || 'documento',
			mimeType: rawFile.type || null,
			bytes: new Uint8Array(await rawFile.arrayBuffer())
		};
	}

	return { conversationId, message, document };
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
			document: null
		};
	} catch {
		throw new AiEngineError('Parâmetros inválidos.', 400);
	}
}
