import { getDb } from '#lib/server/db';
import { getIndexSyncStatus, syncAllBcbIndices } from '#lib/server/bcb/sync';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async () => {
	const db = getDb();
	const results = await syncAllBcbIndices(db);
	const status = getIndexSyncStatus(db);
	const allOk = results.every((r) => r.ok);

	return Response.json({
		ok: allOk,
		results,
		status
	});
};
