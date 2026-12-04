/**
 * Tenant-scoped CRUD for user market benchmark symbols, validating quote
 * availability via the online quote sync service before persisting.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { MarketBenchmarkId } from '#lib/finance/interfaces';
import type { UserDb } from '#lib/server/db';
import { marketBenchmarks } from '#lib/server/db/schema';
import {
	queryUserEarliestTxDate,
	type SymbolSyncResult,
	syncSymbolQuotes
} from '#lib/server/quotes/sync';

export type CreateMarketBenchmarkResult =
	| { ok: true; symbol: MarketBenchmarkId; syncResult: SymbolSyncResult }
	| { ok: false; error: string };

/**
 * List market benchmark symbols for the current tenant, sorted ascending.
 */
export function listMarketBenchmarks(ctx: UserDb): MarketBenchmarkId[] {
	return ctx.db
		.select({ symbol: marketBenchmarks.symbol })
		.from(marketBenchmarks)
		.where(eq(marketBenchmarks.userId, ctx.userId))
		.orderBy(asc(marketBenchmarks.symbol))
		.all()
		.map((row) => row.symbol);
}

/**
 * Validate coverage and persist a new market benchmark symbol for the current user.
 * Rejects without inserting if the provider returns no quotes and cache is empty.
 */
export async function createMarketBenchmark(
	ctx: UserDb,
	symbol: MarketBenchmarkId
): Promise<CreateMarketBenchmarkResult> {
	const existing = ctx.db
		.select({ symbol: marketBenchmarks.symbol })
		.from(marketBenchmarks)
		.where(and(eq(marketBenchmarks.userId, ctx.userId), eq(marketBenchmarks.symbol, symbol)))
		.get();
	if (existing) {
		return { ok: false, error: 'Este símbolo já foi adicionado aos seus benchmarks.' };
	}

	const syncResult = await syncSymbolQuotes(ctx.db, symbol, {
		isBenchmark: true,
		earliestTxDate: queryUserEarliestTxDate(ctx)
	});
	if (!syncResult.ok) {
		return {
			ok: false,
			error: syncResult.error ?? 'Não foi possível sincronizar cotações para este símbolo.'
		};
	}

	ctx.db.insert(marketBenchmarks).values({ userId: ctx.userId, symbol }).run();

	return { ok: true, symbol, syncResult };
}

/**
 * Delete a market benchmark owned by the current tenant while keeping shared
 * cached quotes in `cached_online_valuations` intact.
 */
export function deleteMarketBenchmark(ctx: UserDb, symbol: MarketBenchmarkId): boolean {
	const deleted = ctx.db
		.delete(marketBenchmarks)
		.where(and(eq(marketBenchmarks.userId, ctx.userId), eq(marketBenchmarks.symbol, symbol)))
		.returning({ symbol: marketBenchmarks.symbol })
		.get();
	return Boolean(deleted);
}
