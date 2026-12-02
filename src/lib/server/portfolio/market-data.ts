/**
 * Request-scoped server provider that lazily loads and memoizes BCB index rates,
 * tenant projection assumptions, and Yahoo benchmark prices into `MarketData`.
 */
import type Decimal from 'decimal.js';
import { eq, inArray } from 'drizzle-orm';
import { MarketData } from '#lib/finance/market-data';
import type { UserDb } from '#lib/server/db';
import {
	cachedOnlineValuations,
	type IndexName,
	indexRates,
	type MarketBenchmarkId,
	projectionAssumptions
} from '#lib/server/db/schema';
import { DEFAULT_PROJECTION_ASSUMPTIONS } from '#lib/server/portfolio/settings';
import { MARKET_BENCHMARKS } from '#lib/server/quotes/sync';
import type { IsoDate } from '#lib/utils/date';

/**
 * Request-scoped lazy loader for market rates, benchmark prices, and tenant assumptions.
 */
export class MarketDataProvider {
	private readonly ctx: UserDb;
	private bcbRates: MarketData | null = null;
	private allRates: MarketData | null = null;

	/**
	 * Bind the provider to the current authenticated user's database context.
	 */
	public constructor(ctx: UserDb) {
		this.ctx = ctx;
	}

	/**
	 * Load and memoize BCB index rates (CDI, SELIC, IPCA) and tenant projection
	 * assumptions without querying external benchmark prices.
	 */
	public getBcbRates(): MarketData {
		if (this.bcbRates) return this.bcbRates;

		const { cdi, selic, ipca } = queryIndexRates(this.ctx);
		const assumptions = queryAssumptions(this.ctx);

		this.bcbRates = new MarketData({
			dailyRates: { CDI: cdi, SELIC: selic },
			monthlyRates: { IPCA: ipca },
			assumptions
		});
		return this.bcbRates;
	}

	/**
	 * Load and memoize all market data (BCB rates, tenant assumptions, and external
	 * benchmark closing prices), reusing any already-loaded BCB series.
	 */
	public getAllRates(): MarketData {
		if (this.allRates) return this.allRates;

		const bcb = this.getBcbRates();
		const prices = queryBenchmarkPrices(this.ctx);

		this.allRates = new MarketData({
			dailyRates: {
				CDI: bcb.getDailyIndex('CDI'),
				SELIC: bcb.getDailyIndex('SELIC')
			},
			monthlyRates: {
				IPCA: bcb.getMonthlyIndex('IPCA')
			},
			assumptions: {
				CDI: bcb.getAssumption('CDI') ?? undefined,
				SELIC: bcb.getAssumption('SELIC') ?? undefined,
				IPCA: bcb.getAssumption('IPCA') ?? undefined
			},
			benchmarkPrices: prices
		});
		return this.allRates;
	}
}

/**
 * Query all cached BCB daily and monthly index observations from SQLite.
 */
function queryIndexRates(ctx: UserDb): {
	cdi: Map<IsoDate, Decimal>;
	selic: Map<IsoDate, Decimal>;
	ipca: Map<IsoDate, Decimal>;
} {
	const rows = ctx.db.select().from(indexRates).all();
	const cdi = new Map<IsoDate, Decimal>();
	const selic = new Map<IsoDate, Decimal>();
	const ipca = new Map<IsoDate, Decimal>();

	for (const row of rows) {
		if (row.indexName === 'CDI') cdi.set(row.date, row.value);
		else if (row.indexName === 'SELIC') selic.set(row.date, row.value);
		else ipca.set(row.date, row.value);
	}

	return { cdi, selic, ipca };
}

/**
 * Query tenant-scoped projection assumptions merged over system defaults.
 */
function queryAssumptions(ctx: UserDb): Record<IndexName, Decimal> {
	const rows = ctx.db
		.select()
		.from(projectionAssumptions)
		.where(eq(projectionAssumptions.userId, ctx.userId))
		.all();

	const assumptions: Record<IndexName, Decimal> = { ...DEFAULT_PROJECTION_ASSUMPTIONS };
	for (const row of rows) {
		assumptions[row.indexName] = row.annualRate;
	}
	return assumptions;
}

/**
 * Query all cached external benchmark closing prices grouped by benchmark ID.
 */
function queryBenchmarkPrices(
	ctx: UserDb
): Partial<Record<MarketBenchmarkId, Map<IsoDate, Decimal>>> {
	const symbols = MARKET_BENCHMARKS.map((b) => b.symbol);
	const rows = ctx.db
		.select()
		.from(cachedOnlineValuations)
		.where(inArray(cachedOnlineValuations.symbol, symbols))
		.all();

	const benchmarksBySymbol = new Map<string, (typeof MARKET_BENCHMARKS)[number]>();
	for (const b of MARKET_BENCHMARKS) {
		benchmarksBySymbol.set(b.symbol, b);
	}

	const pricesByBenchmark: Partial<Record<MarketBenchmarkId, Map<IsoDate, Decimal>>> = {};

	for (const row of rows) {
		const config = benchmarksBySymbol.get(row.symbol);
		if (!config) continue;
		let map = pricesByBenchmark[config.benchmarkId];
		if (!map) {
			map = new Map<IsoDate, Decimal>();
			pricesByBenchmark[config.benchmarkId] = map;
		}
		map.set(row.date, config.useAdjClose ? row.adjClosePrice : row.closePrice);
	}

	return pricesByBenchmark;
}
