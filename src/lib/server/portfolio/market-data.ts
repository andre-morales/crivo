/**
 * Request-scoped server provider that lazily loads and memoizes BCB index rates,
 * tenant projection assumptions, and Yahoo benchmark prices into `MarketData`.
 */
import type Decimal from 'decimal.js';
import { eq, inArray } from 'drizzle-orm';
import type { BenchmarkDefinition } from '#lib/finance/benchmarks';
import type { IndexName, MarketBenchmarkId } from '#lib/finance/interfaces';
import { MarketData } from '#lib/finance/market-data';
import type { UserDb } from '#lib/server/db';
import { cachedOnlineValuations, indexRates, projectionAssumptions } from '#lib/server/db/schema';
import { DEFAULT_PROJECTION_ASSUMPTIONS } from '#lib/server/portfolio/settings';
import { listMarketBenchmarks } from '#lib/server/quotes/benchmarks';
import type { IsoDate } from '#lib/utils/date';

/**
 * Request-scoped lazy loader for market rates, benchmark prices, and tenant assumptions.
 */
export class MarketDataProvider {
	private readonly ctx: UserDb;
	private bcbRates: MarketData | null = null;
	private allRates: MarketData | null = null;
	private marketBenchmarks: MarketBenchmarkId[] | null = null;
	private marketBenchmarkDefs: BenchmarkDefinition[] | null = null;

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
		const prices = queryBenchmarkPrices(this.ctx, this.getMarketBenchmarks());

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

	/**
	 * Return `BenchmarkDefinition` entries for the current user's market benchmarks,
	 * optionally filtered to a set of uppercase symbols.
	 */
	public getMarketBenchmarkDefinitions(
		symbols?: ReadonlySet<MarketBenchmarkId>
	): BenchmarkDefinition[] {
		if (symbols) {
			return this.getMarketBenchmarks()
				.filter((symbol) => symbols.has(symbol))
				.map(toBenchmarkDefinition);
		}
		this.marketBenchmarkDefs ??= this.getMarketBenchmarks().map(toBenchmarkDefinition);
		return this.marketBenchmarkDefs;
	}

	/**
	 * Load and memoize market benchmark symbols for the current tenant.
	 */
	private getMarketBenchmarks(): MarketBenchmarkId[] {
		this.marketBenchmarks ??= listMarketBenchmarks(this.ctx);
		return this.marketBenchmarks;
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
 * Map a persisted market benchmark symbol into a `BenchmarkDefinition`.
 */
function toBenchmarkDefinition(id: MarketBenchmarkId): BenchmarkDefinition {
	return {
		id,
		label: id,
		source: 'EXTERNAL_PRICE',
		defaultVisible: false
	};
}

/**
 * Query all cached external benchmark closing prices grouped by benchmark ID.
 */
function queryBenchmarkPrices(
	ctx: UserDb,
	symbols: readonly MarketBenchmarkId[]
): Map<MarketBenchmarkId, Map<IsoDate, Decimal>> {
	const pricesByBenchmark = new Map<MarketBenchmarkId, Map<IsoDate, Decimal>>();
	if (symbols.length === 0) return pricesByBenchmark;

	const idBySymbol = new Map<string, MarketBenchmarkId>(symbols.map((id) => [id, id]));
	const rows = ctx.db
		.select()
		.from(cachedOnlineValuations)
		.where(inArray(cachedOnlineValuations.symbol, symbols))
		.all();

	for (const row of rows) {
		const id = idBySymbol.get(row.symbol);
		if (!id) continue;
		let map = pricesByBenchmark.get(id);
		if (!map) {
			map = new Map<IsoDate, Decimal>();
			pricesByBenchmark.set(id, map);
		}
		map.set(row.date, row.adjClosePrice);
	}

	return pricesByBenchmark;
}
