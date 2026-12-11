import { deleteConversation } from '#lib/server/ai/conversations';
import { requireUserDb } from '#lib/server/auth/session';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	const ctx = requireUserDb(locals);
	const conversationId = Number(params.id);

	if (!Number.isInteger(conversationId) || conversationId <= 0) {
		return Response.json({ ok: false, error: 'Conversa inválida.' }, { status: 400 });
	}

	const deleted = deleteConversation(ctx, conversationId);
	if (!deleted) {
		return Response.json({ ok: false, error: 'Conversa não encontrada.' }, { status: 404 });
	}

	return Response.json({ ok: true });
};
