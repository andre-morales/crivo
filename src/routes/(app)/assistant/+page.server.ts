import { getAiStatus } from '#lib/server/ai/client';
import {
	type AiChatMessage,
	type AiConversationSummary,
	getConversation,
	listConversations
} from '#lib/server/ai/conversations';
import { requireUserDb } from '#lib/server/auth/session';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const ctx = requireUserDb(locals);
	const conversations = listConversations(ctx);
	const aiStatus = getAiStatus(ctx);

	const isExplicitNew = url.searchParams.get('new') === '1';
	const requestedId = Number(url.searchParams.get('c'));

	let activeConversation: AiConversationSummary | null = null;
	let messages: AiChatMessage[] = [];

	if (!isExplicitNew) {
		const targetId =
			Number.isInteger(requestedId) && requestedId > 0
				? requestedId
				: (conversations.at(0)?.id ?? null);

		if (targetId !== null) {
			const detail = getConversation(ctx, targetId);
			if (detail) {
				activeConversation = detail.conversation;
				messages = detail.messages;
			}
		}
	}

	return {
		conversations,
		activeConversation,
		messages,
		aiStatus
	};
};
