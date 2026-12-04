/**
 * Centralized new-user database seeding for deletable tenant defaults.
 */
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import type { MarketBenchmarkId } from '#lib/finance/interfaces';
import type { CrivoDb } from './index';
import { marketBenchmarks } from './schema';

const DEFAULT_MARKET_BENCHMARKS: readonly MarketBenchmarkId[] = [
	toMarketBenchmarkId('^BVSP'),
	toMarketBenchmarkId('XFIX11.SA'),
	toMarketBenchmarkId('IVVB11.SA')
];

/**
 * Seed initial tenant-owned defaults (such as default market benchmarks)
 * for a newly created user. Idempotent via `onConflictDoNothing()`.
 */
export function seedNewUser(db: CrivoDb, userId: number): void {
	for (const symbol of DEFAULT_MARKET_BENCHMARKS) {
		db.insert(marketBenchmarks).values({ userId, symbol }).onConflictDoNothing().run();
	}
}
