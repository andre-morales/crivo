/**
 * Yahoo Finance driver powered by `yahoo-finance2` for fetching daily
 * historical closing prices (handling cookies, crumbs, and retries).
 */
import type Decimal from 'decimal.js';
import YahooFinance from 'yahoo-finance2';
import { d } from '#lib/finance/decimal';
import { addCalendarDays, type IsoDate } from '#lib/utils/date';

const yahooClient = new YahooFinance({
	suppressNotices: ['yahooSurvey']
});

export interface YahooDailyPrice {
	date: IsoDate;
	close: Decimal;
	adjClose: Decimal;
}

interface YahooChartBar {
	date: Date;
	close: number | null;
	adjclose?: number | null;
}

/**
 * Fetch daily historical prices from Yahoo Finance via `yahoo-finance2` for
 * `[fromDate, toDate]`, formatting bar timestamps in the exchange's local
 * timezone and returning exact decimal strings sorted ascending by ISO date.
 */
export async function fetchYahooDailySeries(params: {
	symbol: string;
	fromDate: IsoDate;
	toDate: IsoDate;
}): Promise<YahooDailyPrice[]> {
	const { symbol, fromDate, toDate } = params;
	if (toDate < fromDate) return [];

	const result = await yahooClient.chart(symbol, {
		period1: fromDate,
		period2: addCalendarDays(toDate, 1),
		interval: '1d'
	});

	const timeZone = result.meta.exchangeTimezoneName || 'America/Sao_Paulo';
	return normalizeYahooChartQuotes(result.quotes, timeZone, fromDate, toDate);
}

/**
 * Normalize raw `yahoo-finance2` chart quotes into sorted, deduplicated
 * `YahooDailyPrice` rows within `[fromDate, toDate]`.
 */
function normalizeYahooChartQuotes(
	quotes: readonly YahooChartBar[],
	timeZone: string,
	fromDate: string,
	toDate: string
): YahooDailyPrice[] {
	// 'en-CA' properly matches ISO dates in YYYY-MM-DD format.
	const dateFormatter = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	});

	const byDate = new Map<IsoDate, YahooDailyPrice>();
	for (const bar of quotes) {
		const rawClose = bar.close;
		if (typeof rawClose !== 'number' || !Number.isFinite(rawClose) || rawClose <= 0) {
			continue;
		}

		const dateIso = dateFormatter.format(bar.date) as IsoDate;
		if (dateIso < fromDate || dateIso > toDate) {
			continue;
		}

		const rawAdj = bar.adjclose;
		const validAdj =
			typeof rawAdj === 'number' && Number.isFinite(rawAdj) && rawAdj > 0 ? rawAdj : rawClose;

		byDate.set(dateIso, {
			date: dateIso,
			close: d(rawClose).toDecimalPlaces(6),
			adjClose: d(validAdj).toDecimalPlaces(6)
		});
	}

	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
