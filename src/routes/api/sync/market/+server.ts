import { requireUserDb } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import { getEnabledAssetQuoteStatuses, syncAllEnabledAssetQuotes } from '#lib/server/quotes/assets';
import {
	getMarketBenchmarkSyncStatus,
	syncAllMarketBenchmarks
} from '#lib/server/quotes/benchmarks';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	const db = getDb();
	const ctx = requireUserDb(locals);
	const results = await syncAllMarketBenchmarks(db);
	const assetResults = await syncAllEnabledAssetQuotes(ctx);
	const status = getMarketBenchmarkSyncStatus(db);
	const assetStatus = getEnabledAssetQuoteStatuses(ctx);
	const allOk = results.every((r) => r.ok) && assetResults.every((r) => r.ok);

	return Response.json({
		ok: allOk,
		results,
		status,
		assetResults,
		assetStatus
	});
};
