import { getDb } from '#lib/server/db';
import { getYahooBenchmarkSyncStatus, syncAllYahooBenchmarks } from '#lib/server/yahoo/benchmarks';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async () => {
	const db = getDb();
	const results = await syncAllYahooBenchmarks(db);
	const status = getYahooBenchmarkSyncStatus(db);
	const allOk = results.every((r) => r.ok);

	return Response.json({
		ok: allOk,
		results,
		status
	});
};
