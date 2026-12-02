import { requireUserDb } from '#lib/server/auth/session';
import { getMarketSyncStatuses, syncAllMarketSymbols } from '#lib/server/quotes/sync';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	const results = await syncAllMarketSymbols(ctx);
	const status = getMarketSyncStatuses(ctx);
	const allOk = results.every((r) => r.ok);

	return Response.json({
		ok: allOk,
		results,
		status
	});
};
