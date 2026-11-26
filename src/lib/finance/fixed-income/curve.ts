import Decimal from 'decimal.js';
import type { Indexer, IndexName } from '#lib/server/db/schema';
import { addMonths, formatIsoDate, parseIsoDate } from '#lib/utils/date';
import { businessDaysInMonth, countBusinessDays, listBusinessDays } from './calendar';
import { d, type DecimalInput, dOrZero, maxZero, ONE, ZERO } from '../decimal';
import {
	type LedgerTransaction,
	resolveDisposalQuantity,
	sortTransactionsChronologically
} from '../ledger';

const ANBIMA_BUSINESS_DAYS_PER_YEAR = new Decimal(252);
const MONTHS_PER_YEAR = new Decimal(12);

export interface FixedIncomeTermsInput {
	indexer: Indexer;
	rate: DecimalInput;
	indexLagMonths?: number;
	anniversaryDay?: number | null;
	useLotDateAnniversary?: boolean;
}

export interface IndexRateLookup {
	dailyRates?: Partial<Record<'CDI' | 'SELIC', ReadonlyMap<string, DecimalInput>>>;
	monthlyRates?: Partial<Record<'IPCA', ReadonlyMap<string, DecimalInput>>>;
}

export type ProjectionAssumptionsInput = Partial<Record<IndexName, DecimalInput>>;

export interface CurveLotValuation {
	txId: number;
	date: string;
	quantity: Decimal;
	rate: Decimal;
	curveValue: Decimal;
}

export interface CurveValuationResult {
	asOfDate: string;
	totalCurveValue: Decimal;
	lots: CurveLotValuation[];
	isEstimated: boolean;
	dataAvailableUntil: string | null;
}

export interface FixedIncomeCurveSample {
	totalCurveValue: Decimal;
	lots: CurveLotValuation[];
	isEstimated: boolean;
}

export interface CalculateFixedIncomeCurveParams {
	terms: FixedIncomeTermsInput;
	transactions: readonly LedgerTransaction[];
	asOfDate: string;
	indexRates?: IndexRateLookup;
	assumptions?: ProjectionAssumptionsInput;
}

interface PreparedSeries {
	rates: Map<string, Decimal>;
	sortedDates: string[];
	latestDate: string | null;
}

interface CurveContext {
	indexer: Indexer;
	defaultRate: Decimal;
	indexLagMonths: number;
	anniversaryDay: number | null;
	useLotDateAnniversary: boolean;
	cdiSeries: PreparedSeries;
	selicSeries: PreparedSeries;
	ipcaSeries: PreparedSeries;
	assumptions: ProjectionAssumptionsInput;
	periodBusinessDaysCache: Map<string, number>;
}

/**
 * Calculate Marcação na Curva for a Renda Fixa asset as of `asOfDate`.
 *
 * Replays the ledger timeline segment-by-segment across ANBIMA 252 business days
 * so that per-lot contracted rates, partial FIFO sales, and COUPON/AMORTIZATION
 * deductions only affect the exact lots open on each event date.
 */
export function calculateFixedIncomeCurve(
	params: CalculateFixedIncomeCurveParams
): CurveValuationResult {
	const { terms, transactions, asOfDate, indexRates, assumptions = {} } = params;
	const ctx = createCurveContext(terms, indexRates, assumptions);
	const dataAvailableUntil = resolveDataAvailableUntil(ctx);

	const sorted = sortTransactionsChronologically(transactions, asOfDate);
	const { eventsByDate, checkpoints } = buildTimelineCheckpoints(sorted, asOfDate);

	const openLots: CurveLotValuation[] = [];
	let isEstimated = false;
	let prevDate: string | null = null;

	for (const checkpointDate of checkpoints) {
		if (prevDate !== null && openLots.length > 0) {
			if (accrueSegment(openLots, prevDate, checkpointDate, ctx)) {
				isEstimated = true;
			}
		}

		const dayEvents = eventsByDate.get(checkpointDate);
		if (dayEvents) {
			applyCurveDayEvents(openLots, dayEvents, ctx.defaultRate);
		}
		prevDate = checkpointDate;
	}

	const totalCurveValue = openLots.reduce((acc, lot) => acc.plus(lot.curveValue), ZERO);

	return {
		asOfDate,
		totalCurveValue,
		lots: openLots,
		isEstimated,
		dataAvailableUntil
	};
}

/**
 * Sample Marcação na Curva across an ascending array of ISO dates in a single
 * forward pass, reusing the exact ANBIMA 252-day curve engine.
 */
export function sampleFixedIncomeCurve(params: {
	terms: FixedIncomeTermsInput;
	transactions: readonly LedgerTransaction[];
	dates: readonly string[];
	indexRates?: IndexRateLookup;
	assumptions?: ProjectionAssumptionsInput;
}): FixedIncomeCurveSample[] {
	const { terms, transactions, dates, indexRates, assumptions = {} } = params;
	if (dates.length === 0) return [];

	const ctx = createCurveContext(terms, indexRates, assumptions);
	const sorted = sortTransactionsChronologically(transactions, dates[dates.length - 1]);
	const { eventsByDate } = buildTimelineCheckpoints(sorted, dates[dates.length - 1]);
	const eventDates = [...eventsByDate.keys()];

	const openLots: CurveLotValuation[] = [];
	let isEstimated = false;
	let prevDate: string | null = null;
	let eventIdx = 0;

	// Apply any events strictly before dates[0]
	while (eventIdx < eventDates.length && eventDates[eventIdx] < dates[0]) {
		const evDate = eventDates[eventIdx];
		if (prevDate !== null && openLots.length > 0) {
			if (accrueSegment(openLots, prevDate, evDate, ctx)) isEstimated = true;
		}
		applyCurveDayEvents(openLots, eventsByDate.get(evDate)!, ctx.defaultRate);
		prevDate = evDate;
		eventIdx += 1;
	}

	const samples: FixedIncomeCurveSample[] = [];
	for (const targetDate of dates) {
		if (prevDate !== null && openLots.length > 0) {
			if (accrueSegment(openLots, prevDate, targetDate, ctx)) {
				isEstimated = true;
			}
		}
		const dayEvents = eventsByDate.get(targetDate);
		if (dayEvents) {
			applyCurveDayEvents(openLots, dayEvents, ctx.defaultRate);
		}
		prevDate = targetDate;

		const totalCurveValue = openLots.reduce((acc, lot) => acc.plus(lot.curveValue), ZERO);
		samples.push({
			totalCurveValue,
			lots: openLots.map((lot) => ({ ...lot })),
			isEstimated
		});
	}

	return samples;
}

/**
 * Build normalized CurveContext from terms, index rates, and assumptions.
 */
function createCurveContext(
	terms: FixedIncomeTermsInput,
	indexRates: IndexRateLookup | undefined,
	assumptions: ProjectionAssumptionsInput
): CurveContext {
	return {
		indexer: terms.indexer,
		defaultRate: d(terms.rate),
		indexLagMonths: terms.indexLagMonths ?? 0,
		anniversaryDay: terms.anniversaryDay ?? null,
		useLotDateAnniversary: terms.useLotDateAnniversary ?? false,
		cdiSeries: prepareSeries(indexRates?.dailyRates?.CDI),
		selicSeries: prepareSeries(indexRates?.dailyRates?.SELIC),
		ipcaSeries: prepareSeries(indexRates?.monthlyRates?.IPCA),
		assumptions,
		periodBusinessDaysCache: new Map<string, number>()
	};
}

/**
 * Resolve the latest cached index observation date relevant to the asset's indexer,
 * or null for fixed-rate (PRE) instruments that need no market series.
 */
function resolveDataAvailableUntil(ctx: CurveContext): string | null {
	switch (ctx.indexer) {
		case 'CDI_PCT':
		case 'CDI_PLUS':
			return ctx.cdiSeries.latestDate;
		case 'SELIC_PLUS':
			return ctx.selicSeries.latestDate;
		case 'IPCA_PLUS':
			return ctx.ipcaSeries.latestDate;
		case 'PRE':
			return null;
	}
}

/**
 * Accrue all currently open lots across ANBIMA business days in (fromDate, toDate].
 * Returns true if any fallback/estimated rate was used during this segment.
 */
function accrueSegment(
	openLots: CurveLotValuation[],
	fromDate: string,
	toDate: string,
	ctx: CurveContext
): boolean {
	if (openLots.length === 0 || toDate <= fromDate) return false;

	const businessDays = listBusinessDays(fromDate, toDate);
	if (businessDays.length === 0) return false;

	switch (ctx.indexer) {
		case 'PRE':
			return accruePre(openLots, businessDays.length);
		case 'CDI_PCT':
			return accrueCdiPct(openLots, businessDays, ctx);
		case 'IPCA_PLUS':
			return accrueIpcaPlus(openLots, businessDays, ctx);
		case 'CDI_PLUS':
			return accrueIndexPlusSpread(openLots, businessDays, ctx.cdiSeries, ctx.assumptions.CDI);
		case 'SELIC_PLUS':
			return accrueIndexPlusSpread(openLots, businessDays, ctx.selicSeries, ctx.assumptions.SELIC);
	}
}

/**
 * Apply all ledger events occurring on a single checkpoint date to the open curve lots.
 */
function applyCurveDayEvents(
	openLots: CurveLotValuation[],
	dayEvents: readonly LedgerTransaction[],
	defaultRate: Decimal
): void {
	for (const tx of dayEvents) {
		const gross = d(tx.grossAmount);
		switch (tx.type) {
			case 'BUY': {
				const qty = dOrZero(tx.quantity);
				if (qty.lte(ZERO)) {
					throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
				}
				openLots.push({
					txId: tx.id,
					date: tx.date,
					quantity: qty,
					rate:
						tx.contractedRate !== null && tx.contractedRate !== undefined
							? d(tx.contractedRate)
							: defaultRate,
					curveValue: gross
				});
				break;
			}

			case 'COUPON':
			case 'AMORTIZATION':
				deductPayoutFromOpenLots(openLots, gross);
				break;

			case 'SELL':
			case 'MATURITY': {
				const qty = resolveDisposalQuantity(tx, openLots);
				disposeCurveLotsFifo(openLots, qty);
				break;
			}

			default:
				throw new Error(`Unsupported transaction type for curve valuation: ${tx.type}`);
		}
	}
}

/**
 * Normalize an optional ReadonlyMap of raw rate strings/numbers into a Decimal map
 * paired with its ascending sorted date keys for fast fallback lookups.
 */
function prepareSeries(raw?: ReadonlyMap<string, DecimalInput>): PreparedSeries {
	const rates = new Map<string, Decimal>();
	if (!raw) {
		return { rates, sortedDates: [], latestDate: null };
	}

	for (const [date, value] of raw.entries()) {
		rates.set(date, d(value));
	}

	const sortedDates = [...rates.keys()].sort();
	const latestDate = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
	return { rates, sortedDates, latestDate };
}

/**
 * Find the most recent rate on or before targetDate using binary search on sortedDates.
 * Returns null if no historical observation exists on or before targetDate.
 */
function findLatestRateOnOrBefore(series: PreparedSeries, targetDate: string): Decimal | null {
	const { sortedDates, rates } = series;
	if (sortedDates.length === 0) return null;

	let low = 0;
	let high = sortedDates.length - 1;
	let bestIdx = -1;

	while (low <= high) {
		const mid = (low + high) >> 1;
		if (sortedDates[mid] <= targetDate) {
			bestIdx = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}

	return bestIdx >= 0 ? (rates.get(sortedDates[bestIdx]) ?? null) : null;
}

/**
 * Shift (year, month) backwards by lagMonths and return the first-of-month ISO key (YYYY-MM-01)
 * matching how monthly IPCA observations are stored in index_rates.
 */
function laggedMonthKey(year: number, month: number, lagMonths: number): string {
	const totalMonths = year * 12 + (month - 1) - lagMonths;
	const refYear = Math.floor(totalMonths / 12);
	const refMonth = (totalMonths % 12) + 1;
	return formatIsoDate(refYear, refMonth, 1);
}

/**
 * Convert an annual rate fraction (e.g. 0.115) into its ANBIMA 252-day daily equivalent:
 * (1 + R)^(1/252) - 1.
 */
function annualToDailyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR)).minus(ONE);
}

/**
 * Convert an annual rate fraction (e.g. 0.045) into its monthly equivalent:
 * (1 + R)^(1/12) - 1.
 */
function annualToMonthlyRate(annualRate: Decimal): Decimal {
	return ONE.plus(annualRate).pow(ONE.div(MONTHS_PER_YEAR)).minus(ONE);
}

/**
 * Resolve a valid ISO anniversary date for a given (year, month) by clamping
 * anniversaryDay to the last calendar day of shorter months (e.g. 31 -> 28 in Feb).
 */
function resolveAnniversaryDate(year: number, month: number, anniversaryDay: number): string {
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return formatIsoDate(year, month, Math.min(anniversaryDay, lastDay));
}

/**
 * Resolve the IPCA accrual period metadata for a single business day:
 * - `refMonthKey`: lagged monthly IPCA lookup key (YYYY-MM-01)
 * - `duInPeriod`: total ANBIMA business days in that accrual period
 *
 * When `effectiveAnniversaryDay` is set (e.g. 15 for NTN-B/CRA or purchase day for CDB),
 * periods span `(anniversary(M), anniversary(M+1)]` and reference month `M - lag`.
 * When null, periods align to calendar months `[1st, last day]` of month `M`.
 */
function resolveIpcaPeriodForDay(
	dayIso: string,
	effectiveAnniversaryDay: number | null,
	ctx: CurveContext
): { refMonthKey: string; duInPeriod: number } {
	const { year, month } = parseIsoDate(dayIso);

	if (effectiveAnniversaryDay === null) {
		const cacheKey = `cal:${year}-${month}`;
		let duInPeriod = ctx.periodBusinessDaysCache.get(cacheKey);
		if (duInPeriod === undefined) {
			duInPeriod = businessDaysInMonth(year, month);
			ctx.periodBusinessDaysCache.set(cacheKey, duInPeriod);
		}
		return {
			refMonthKey: laggedMonthKey(year, month, ctx.indexLagMonths),
			duInPeriod
		};
	}

	const currentMonthAnniversary = resolveAnniversaryDate(year, month, effectiveAnniversaryDay);
	const periodStartYm =
		dayIso <= currentMonthAnniversary ? addMonths(year, month, -1) : { year, month };
	const periodEndYm = addMonths(periodStartYm.year, periodStartYm.month, 1);

	const startIso = resolveAnniversaryDate(
		periodStartYm.year,
		periodStartYm.month,
		effectiveAnniversaryDay
	);
	const endIso = resolveAnniversaryDate(
		periodEndYm.year,
		periodEndYm.month,
		effectiveAnniversaryDay
	);

	const cacheKey = `ann:${startIso}:${endIso}`;
	let duInPeriod = ctx.periodBusinessDaysCache.get(cacheKey);
	if (duInPeriod === undefined) {
		duInPeriod = countBusinessDays(startIso, endIso);
		ctx.periodBusinessDaysCache.set(cacheKey, duInPeriod);
	}

	return {
		refMonthKey: laggedMonthKey(periodStartYm.year, periodStartYm.month, ctx.indexLagMonths),
		duInPeriod
	};
}

/**
 * Accrue fixed-rate (PRE) lots over a given count of ANBIMA business days:
 * balance * (1 + rate)^(du / 252).
 */
function accruePre(openLots: CurveLotValuation[], businessDayCount: number): boolean {
	const duExponent = new Decimal(businessDayCount).div(ANBIMA_BUSINESS_DAYS_PER_YEAR);
	for (const lot of openLots) {
		lot.curveValue = lot.curveValue.times(ONE.plus(lot.rate).pow(duExponent));
	}
	return false;
}

/**
 * Accrue CDI_PCT lots across business days by compounding (1 + dailyCdi * rate).
 * Falls back to the latest known CDI or global CDI assumption when data is missing.
 */
function accrueCdiPct(
	openLots: CurveLotValuation[],
	businessDays: readonly string[],
	ctx: CurveContext
): boolean {
	let usedFallback = false;
	const fallbackDaily =
		ctx.assumptions.CDI !== undefined ? annualToDailyRate(d(ctx.assumptions.CDI)) : ZERO;

	for (const dayIso of businessDays) {
		let dailyCdi = ctx.cdiSeries.rates.get(dayIso);
		if (dailyCdi === undefined) {
			usedFallback = true;
			dailyCdi = findLatestRateOnOrBefore(ctx.cdiSeries, dayIso) ?? fallbackDaily;
		}

		for (const lot of openLots) {
			lot.curveValue = lot.curveValue.times(ONE.plus(dailyCdi.times(lot.rate)));
		}
	}

	return usedFallback;
}

/**
 * Accrue IPCA_PLUS lots across business days using lagged monthly IPCA pro-rated
 * by business days in each calendar month, multiplied by (1 + spread)^(1 / 252).
 */
function accrueIpcaPlus(
	openLots: CurveLotValuation[],
	businessDays: readonly string[],
	ctx: CurveContext
): boolean {
	let usedFallback = false;
	const fallbackMonthly =
		ctx.assumptions.IPCA !== undefined ? annualToMonthlyRate(d(ctx.assumptions.IPCA)) : ZERO;

	const dailySpreadExponent = ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR);
	const lotDailySpreadFactors = openLots.map((lot) => ONE.plus(lot.rate).pow(dailySpreadExponent));
	const lotAnniversaryDays = openLots.map(
		(lot) => ctx.anniversaryDay ?? (ctx.useLotDateAnniversary ? parseIsoDate(lot.date).day : null)
	);

	for (const dayIso of businessDays) {
		for (let i = 0; i < openLots.length; i++) {
			const { refMonthKey, duInPeriod } = resolveIpcaPeriodForDay(
				dayIso,
				lotAnniversaryDays[i],
				ctx
			);

			let monthlyIpca = ctx.ipcaSeries.rates.get(refMonthKey);
			if (monthlyIpca === undefined) {
				usedFallback = true;
				monthlyIpca = findLatestRateOnOrBefore(ctx.ipcaSeries, refMonthKey) ?? fallbackMonthly;
			}

			const dailyInflationFactor = ONE.plus(monthlyIpca).pow(ONE.div(duInPeriod));
			openLots[i].curveValue = openLots[i].curveValue.times(
				dailyInflationFactor.times(lotDailySpreadFactors[i])
			);
		}
	}

	return usedFallback;
}

/**
 * Accrue CDI_PLUS or SELIC_PLUS lots across business days by compounding
 * (1 + dailyIndex) * (1 + spread)^(1 / 252).
 * Falls back to the latest known daily index rate or global assumption when data is missing.
 */
function accrueIndexPlusSpread(
	openLots: CurveLotValuation[],
	businessDays: readonly string[],
	series: PreparedSeries,
	assumptionAnnual?: DecimalInput
): boolean {
	let usedFallback = false;
	const fallbackDaily =
		assumptionAnnual !== undefined ? annualToDailyRate(d(assumptionAnnual)) : ZERO;
	const dailySpreadExponent = ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR);
	const lotDailySpreadFactors = openLots.map((lot) => ONE.plus(lot.rate).pow(dailySpreadExponent));

	for (const dayIso of businessDays) {
		let dailyIndex = series.rates.get(dayIso);
		if (dailyIndex === undefined) {
			usedFallback = true;
			dailyIndex = findLatestRateOnOrBefore(series, dayIso) ?? fallbackDaily;
		}

		const indexFactor = ONE.plus(dailyIndex);
		for (let i = 0; i < openLots.length; i++) {
			openLots[i].curveValue = openLots[i].curveValue
				.times(indexFactor)
				.times(lotDailySpreadFactors[i]);
		}
	}

	return usedFallback;
}

/**
 * Deduct a gross COUPON or AMORTIZATION payout proportionally from the accruing
 * curve balances of all lots open on the payout date, floored at zero.
 */
function deductPayoutFromOpenLots(openLots: CurveLotValuation[], grossPayout: Decimal): void {
	if (openLots.length === 0 || grossPayout.lte(ZERO)) return;

	const totalBalance = openLots.reduce((acc, lot) => acc.plus(lot.curveValue), ZERO);
	if (totalBalance.lte(ZERO)) return;

	if (grossPayout.gte(totalBalance)) {
		for (const lot of openLots) {
			lot.curveValue = ZERO;
		}
		return;
	}

	for (const lot of openLots) {
		if (lot.curveValue.gt(ZERO)) {
			const share = lot.curveValue.div(totalBalance);
			lot.curveValue = maxZero(lot.curveValue.minus(grossPayout.times(share)));
		}
	}
}

/**
 * Consume open curve lots in FIFO order on a SELL or MATURITY event,
 * scaling down the surviving lot's curve balance proportionally to remaining quantity.
 */
function disposeCurveLotsFifo(openLots: CurveLotValuation[], quantityToDispose: Decimal): void {
	let remaining = quantityToDispose;

	while (remaining.gt(ZERO)) {
		if (openLots.length === 0) {
			throw new Error(
				`Insufficient open quantity for curve disposal: short by ${remaining.toFixed()}`
			);
		}
		const lot = openLots[0];

		if (remaining.gte(lot.quantity)) {
			remaining = remaining.minus(lot.quantity);
			openLots.shift();
		} else {
			const remainingRatio = lot.quantity.minus(remaining).div(lot.quantity);
			lot.quantity = lot.quantity.minus(remaining);
			lot.curveValue = lot.curveValue.times(remainingRatio);
			remaining = ZERO;
		}
	}
}

/**
 * Group chronologically sorted transactions by date and build the ordered list
 * of unique checkpoint dates ending at asOfDate.
 */
function buildTimelineCheckpoints(
	sorted: readonly LedgerTransaction[],
	asOfDate: string
): { eventsByDate: Map<string, LedgerTransaction[]>; checkpoints: string[] } {
	const eventsByDate = new Map<string, LedgerTransaction[]>();
	for (const tx of sorted) {
		const list = eventsByDate.get(tx.date);
		if (list) {
			list.push(tx);
		} else {
			eventsByDate.set(tx.date, [tx]);
		}
	}

	const checkpoints = [...eventsByDate.keys()];
	if (checkpoints.length === 0 || checkpoints[checkpoints.length - 1] < asOfDate) {
		checkpoints.push(asOfDate);
	}

	return { eventsByDate, checkpoints };
}
