/**
 * Pure immutable market-data container holding pre-indexed BCB index rates,
 * benchmark price series, and macro projection assumptions.
 */
import type Decimal from 'decimal.js';
import type { IndexName, MarketBenchmarkId } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { d, type DecimalInput } from './decimal';
import { RateSeries } from './rates';

type DailyIndexName = 'CDI' | 'SELIC';
type MonthlyIndexName = 'IPCA';
type SeriesInput = ReadonlyMap<IsoDate, DecimalInput> | RateSeries;

const EMPTY_RATE_SERIES = new RateSeries();

/**
 * Immutable market-data snapshot consumed by pure finance engines.
 */
export class MarketData {
	private readonly dailyIndices: Record<DailyIndexName, RateSeries>;
	private readonly monthlyIndices: Record<MonthlyIndexName, RateSeries>;
	private readonly benchmarks: Partial<Record<MarketBenchmarkId, RateSeries>>;
	private readonly assumptions: Partial<Record<IndexName, Decimal>>;

	/**
	 * Normalize raw BCB rates, benchmark prices, and macro assumptions into
	 * pre-sorted `RateSeries` instances and `Decimal` values.
	 */
	public constructor(
		raw: {
			dailyRates?: Partial<Record<DailyIndexName, SeriesInput>>;
			monthlyRates?: Partial<Record<MonthlyIndexName, SeriesInput>>;
			assumptions?: Partial<Record<IndexName, DecimalInput>>;
			benchmarkPrices?: Partial<Record<MarketBenchmarkId, SeriesInput>>;
		} = {}
	) {
		this.dailyIndices = {
			CDI: toRateSeries(raw.dailyRates?.CDI),
			SELIC: toRateSeries(raw.dailyRates?.SELIC)
		};
		this.monthlyIndices = {
			IPCA: toRateSeries(raw.monthlyRates?.IPCA)
		};

		const normalizedBenchmarks: Partial<Record<MarketBenchmarkId, RateSeries>> = {};
		if (raw.benchmarkPrices) {
			for (const [id, series] of Object.entries(raw.benchmarkPrices) as Array<
				[MarketBenchmarkId, SeriesInput | undefined]
			>) {
				if (series !== undefined) {
					normalizedBenchmarks[id] = toRateSeries(series);
				}
			}
		}
		this.benchmarks = normalizedBenchmarks;

		const normalizedAssumptions: Partial<Record<IndexName, Decimal>> = {};
		if (raw.assumptions) {
			for (const [name, value] of Object.entries(raw.assumptions) as Array<
				[IndexName, DecimalInput | undefined]
			>) {
				if (value !== undefined) {
					normalizedAssumptions[name] = d(value);
				}
			}
		}
		this.assumptions = normalizedAssumptions;
	}

	/**
	 * Return the daily rate series for `CDI` or `SELIC`.
	 */
	public getDailyIndex(name: DailyIndexName): RateSeries {
		return this.dailyIndices[name];
	}

	/**
	 * Return the monthly rate series for `IPCA`.
	 */
	public getMonthlyIndex(name: MonthlyIndexName): RateSeries {
		return this.monthlyIndices[name];
	}

	/**
	 * Return the closing-price series for an external benchmark, or an empty series if absent.
	 */
	public getBenchmark(id: MarketBenchmarkId): RateSeries {
		return this.benchmarks[id] ?? EMPTY_RATE_SERIES;
	}

	/**
	 * Return the configured annual projection assumption for `name`, or `null` if unset.
	 */
	public getAssumption(name: IndexName): Decimal | null {
		return this.assumptions[name] ?? null;
	}
}

/**
 * Reuse an existing `RateSeries` or wrap a raw date-value map.
 */
function toRateSeries(input: SeriesInput | undefined): RateSeries {
	if (input === undefined) return EMPTY_RATE_SERIES;
	return input instanceof RateSeries ? input : new RateSeries(input);
}
