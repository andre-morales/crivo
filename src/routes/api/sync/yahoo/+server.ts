import { getDb } from '#lib/server/db';
import { requireUserDb } from '#lib/server/auth/session';
import { getYahooBenchmarkSyncStatus, syncAllYahooBenchmarks } from '#lib/server/yahoo/benchmarks';
import { getEnabledYahooAssetStatuses, syncAllEnabledYahooAssets } from '#lib/server/yahoo/assets';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	const db = getDb();
	const ctx = requireUserDb(locals);
	const results = await syncAllYahooBenchmarks(db);
	const assetResults = await syncAllEnabledYahooAssets(ctx);
	const status = getYahooBenchmarkSyncStatus(db);
	const assetStatus = getEnabledYahooAssetStatuses(ctx);
	const allOk = results.every((r) => r.ok) && assetResults.every((r) => r.ok);

	return Response.json({
		ok: allOk,
		results,
		status,
		assetResults,
		assetStatus
	});
};
