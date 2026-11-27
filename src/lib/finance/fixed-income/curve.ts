import Decimal from 'decimal.js';
import type { Indexer, IndexName } from '#lib/server/db/schema';
import { addMonths, formatIsoDate, parseIsoDate } from '#lib/utils/date';
import { businessDaysInMonth, countBusinessDays, listBusinessDays } from './calendar';
import { d, type DecimalInput, dOrZero, maxZero, ONE, ZERO } from '../decimal';
import {
	type LedgerTransaction,
	resolveDisposalQuantity,
	sortTransactionsChronologically
} from '../ledger/core';
import {
	ANBIMA_BUSINESS_DAYS_PER_YEAR,
	annualToDailyRate,
	annualToMonthlyRate,
	findLatestRateOnOrBefore,
	type PreparedSeries,
	prepareSeries
} from '../rates';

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
	const cursor = new CurveCursor(terms, transactions, asOfDate, indexRates, assumptions);
	cursor.advanceTo(asOfDate);
	return cursor.toValuationResult(asOfDate);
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

	const cursor = new CurveCursor(
		terms,
		transactions,
		dates[dates.length - 1],
		indexRates,
		assumptions
	);

	return dates.map((targetDate) => {
		cursor.advanceTo(targetDate);
		return cursor.snapshot();
	});
}

/**
 * Stateful timeline cursor that steps open Renda Fixa lots forward across
 * ANBIMA 252-day accrual segments and ledger events.
 */
class CurveCursor {
	private readonly indexer: Indexer;
	private readonly defaultRate: Decimal;
	private readonly indexLagMonths: number;
	private readonly anniversaryDay: number | null;
	private readonly useLotDateAnniversary: boolean;
	private readonly cdiSeries: PreparedSeries;
	private readonly selicSeries: PreparedSeries;
	private readonly ipcaSeries: PreparedSeries;
	private readonly assumptions: ProjectionAssumptionsInput;
	private readonly periodBusinessDaysCache = new Map<string, number>();
	private readonly eventsByDate: Map<string, LedgerTransaction[]>;
	private readonly eventDates: string[];
	private readonly openLots: CurveLotValuation[] = [];
	private eventIdx = 0;
	private prevDate: string | null = null;
	private isEstimated = false;

	/**
	 * Initialize a curve cursor from contract terms, ledger transactions up to `maxDate`,
	 * market index series, and projection assumptions.
	 */
	public constructor(
		terms: FixedIncomeTermsInput,
		transactions: readonly LedgerTransaction[],
		maxDate: string,
		indexRates: IndexRateLookup | undefined,
		assumptions: ProjectionAssumptionsInput
	) {
		this.indexer = terms.indexer;
		this.defaultRate = d(terms.rate);
		this.indexLagMonths = terms.indexLagMonths ?? 0;
		this.anniversaryDay = terms.anniversaryDay ?? null;
		this.useLotDateAnniversary = terms.useLotDateAnniversary ?? false;
		this.cdiSeries = prepareSeries(indexRates?.dailyRates?.CDI);
		this.selicSeries = prepareSeries(indexRates?.dailyRates?.SELIC);
		this.ipcaSeries = prepareSeries(indexRates?.monthlyRates?.IPCA);
		this.assumptions = assumptions;

		const sorted = sortTransactionsChronologically(transactions, maxDate);
		this.eventsByDate = groupEventsByDate(sorted);
		this.eventDates = [...this.eventsByDate.keys()];
	}

	/**
	 * Advance the cursor chronologically through all ledger events up to `targetDate`
	 * and accrue open lots to `targetDate`.
	 */
	public advanceTo(targetDate: string): void {
		while (this.eventIdx < this.eventDates.length && this.eventDates[this.eventIdx] <= targetDate) {
			const evDate = this.eventDates[this.eventIdx];
			this.stepToDate(evDate);
			this.applyDayEvents(this.eventsByDate.get(evDate)!);
			this.eventIdx += 1;
		}
		this.stepToDate(targetDate);
	}

	/**
	 * Capture an immutable point-in-time sample of the current curve state.
	 */
	public snapshot(): FixedIncomeCurveSample {
		return {
			totalCurveValue: this.computeTotalCurveValue(),
			lots: this.openLots.map((lot) => ({ ...lot })),
			isEstimated: this.isEstimated
		};
	}

	/**
	 * Build the full valuation result as of `asOfDate`.
	 */
	public toValuationResult(asOfDate: string): CurveValuationResult {
		return {
			asOfDate,
			totalCurveValue: this.computeTotalCurveValue(),
			lots: this.openLots,
			isEstimated: this.isEstimated,
			dataAvailableUntil: this.resolveDataAvailableUntil()
		};
	}

	/**
	 * Accrue open lots from `prevDate` to `date` if forward progress is made, then advance `prevDate`.
	 */
	private stepToDate(date: string): void {
		if (this.prevDate !== null && date > this.prevDate && this.openLots.length > 0) {
			if (this.accrueSegment(this.prevDate, date)) {
				this.isEstimated = true;
			}
		}
		if (this.prevDate === null || date > this.prevDate) {
			this.prevDate = date;
		}
	}

	/**
	 * Accrue all currently open lots across ANBIMA business days in (fromDate, toDate].
	 * Returns true if any fallback/estimated rate was used during this segment.
	 */
	private accrueSegment(fromDate: string, toDate: string): boolean {
		const businessDays = listBusinessDays(fromDate, toDate);
		if (businessDays.length === 0) return false;

		switch (this.indexer) {
			case 'PRE':
				return accruePre(this.openLots, businessDays.length);
			case 'CDI_PCT':
				return this.accrueCdiPct(businessDays);
			case 'IPCA_PLUS':
				return this.accrueIpcaPlus(businessDays);
			case 'CDI_PLUS':
				return accrueIndexPlusSpread(
					this.openLots,
					businessDays,
					this.cdiSeries,
					this.assumptions.CDI
				);
			case 'SELIC_PLUS':
				return accrueIndexPlusSpread(
					this.openLots,
					businessDays,
					this.selicSeries,
					this.assumptions.SELIC
				);
		}
	}

	/**
	 * Accrue CDI_PCT lots across business days by compounding (1 + dailyCdi * rate).
	 * Falls back to the latest known CDI or global CDI assumption when data is missing.
	 */
	private accrueCdiPct(businessDays: readonly string[]): boolean {
		let usedFallback = false;
		const fallbackDaily =
			this.assumptions.CDI !== undefined ? annualToDailyRate(d(this.assumptions.CDI)) : ZERO;

		for (const dayIso of businessDays) {
			let dailyCdi = this.cdiSeries.rates.get(dayIso);
			if (dailyCdi === undefined) {
				usedFallback = true;
				dailyCdi = findLatestRateOnOrBefore(this.cdiSeries, dayIso) ?? fallbackDaily;
			}

			for (const lot of this.openLots) {
				lot.curveValue = lot.curveValue.times(ONE.plus(dailyCdi.times(lot.rate)));
			}
		}

		return usedFallback;
	}

	/**
	 * Accrue IPCA_PLUS lots across business days using lagged monthly IPCA pro-rated
	 * by business days in each accrual period, multiplied by (1 + spread)^(1 / 252).
	 */
	private accrueIpcaPlus(businessDays: readonly string[]): boolean {
		let usedFallback = false;
		const fallbackMonthly =
			this.assumptions.IPCA !== undefined ? annualToMonthlyRate(d(this.assumptions.IPCA)) : ZERO;

		const dailySpreadExponent = ONE.div(ANBIMA_BUSINESS_DAYS_PER_YEAR);
		const lotDailySpreadFactors = this.openLots.map((lot) =>
			ONE.plus(lot.rate).pow(dailySpreadExponent)
		);
		const lotAnniversaryDays = this.openLots.map(
			(lot) =>
				this.anniversaryDay ?? (this.useLotDateAnniversary ? parseIsoDate(lot.date).day : null)
		);

		for (const dayIso of businessDays) {
			for (let i = 0; i < this.openLots.length; i++) {
				const { refMonthKey, duInPeriod } = this.resolveIpcaPeriodForDay(
					dayIso,
					lotAnniversaryDays[i]
				);

				let monthlyIpca = this.ipcaSeries.rates.get(refMonthKey);
				if (monthlyIpca === undefined) {
					usedFallback = true;
					monthlyIpca = findLatestRateOnOrBefore(this.ipcaSeries, refMonthKey) ?? fallbackMonthly;
				}

				const dailyInflationFactor = ONE.plus(monthlyIpca).pow(ONE.div(duInPeriod));
				this.openLots[i].curveValue = this.openLots[i].curveValue.times(
					dailyInflationFactor.times(lotDailySpreadFactors[i])
				);
			}
		}

		return usedFallback;
	}

	/**
	 * Resolve the IPCA accrual period metadata (`refMonthKey` and `duInPeriod`) for a business day.
	 * When `effectiveAnniversaryDay` is set, periods span `(anniversary(M), anniversary(M+1)]`;
	 * otherwise they align to calendar months.
	 */
	private resolveIpcaPeriodForDay(
		dayIso: string,
		effectiveAnniversaryDay: number | null
	): { refMonthKey: string; duInPeriod: number } {
		const { year, month } = parseIsoDate(dayIso);

		if (effectiveAnniversaryDay === null) {
			const cacheKey = `cal:${year}-${month}`;
			let duInPeriod = this.periodBusinessDaysCache.get(cacheKey);
			if (duInPeriod === undefined) {
				duInPeriod = businessDaysInMonth(year, month);
				this.periodBusinessDaysCache.set(cacheKey, duInPeriod);
			}
			return {
				refMonthKey: laggedMonthKey(year, month, this.indexLagMonths),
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
		let duInPeriod = this.periodBusinessDaysCache.get(cacheKey);
		if (duInPeriod === undefined) {
			duInPeriod = countBusinessDays(startIso, endIso);
			this.periodBusinessDaysCache.set(cacheKey, duInPeriod);
		}

		return {
			refMonthKey: laggedMonthKey(periodStartYm.year, periodStartYm.month, this.indexLagMonths),
			duInPeriod
		};
	}

	/**
	 * Apply all ledger events occurring on a single checkpoint date to the open curve lots.
	 */
	private applyDayEvents(dayEvents: readonly LedgerTransaction[]): void {
		for (const tx of dayEvents) {
			const gross = d(tx.grossAmount);
			switch (tx.type) {
				case 'BUY': {
					const qty = dOrZero(tx.quantity);
					if (qty.lte(ZERO)) {
						throw new Error(`BUY transaction #${tx.id} must have a positive quantity`);
					}
					this.openLots.push({
						txId: tx.id,
						date: tx.date,
						quantity: qty,
						rate:
							tx.contractedRate !== null && tx.contractedRate !== undefined
								? d(tx.contractedRate)
								: this.defaultRate,
						curveValue: gross
					});
					break;
				}

				case 'COUPON':
				case 'AMORTIZATION':
					deductPayoutFromOpenLots(this.openLots, gross);
					break;

				case 'SELL':
				case 'MATURITY': {
					const qty = resolveDisposalQuantity(tx, this.openLots);
					disposeCurveLotsFifo(this.openLots, qty);
					break;
				}

				default:
					throw new Error(`Unsupported transaction type for curve valuation: ${tx.type}`);
			}
		}
	}

	/**
	 * Resolve the latest cached index observation date relevant to this asset's indexer,
	 * or null for fixed-rate (PRE) instruments that need no market series.
	 */
	private resolveDataAvailableUntil(): string | null {
		switch (this.indexer) {
			case 'CDI_PCT':
			case 'CDI_PLUS':
				return this.cdiSeries.latestDate;
			case 'SELIC_PLUS':
				return this.selicSeries.latestDate;
			case 'IPCA_PLUS':
				return this.ipcaSeries.latestDate;
			case 'PRE':
				return null;
		}
	}

	/**
	 * Sum the current curve balance across all open lots.
	 */
	private computeTotalCurveValue(): Decimal {
		return this.openLots.reduce((acc, lot) => acc.plus(lot.curveValue), ZERO);
	}
}

/**
 * Group chronologically sorted transactions by their ISO date key.
 */
function groupEventsByDate(sorted: readonly LedgerTransaction[]): Map<string, LedgerTransaction[]> {
	const eventsByDate = new Map<string, LedgerTransaction[]>();
	for (const tx of sorted) {
		const list = eventsByDate.get(tx.date);
		if (list) {
			list.push(tx);
		} else {
			eventsByDate.set(tx.date, [tx]);
		}
	}
	return eventsByDate;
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
 * Resolve a valid ISO anniversary date for a given (year, month) by clamping
 * anniversaryDay to the last calendar day of shorter months (e.g. 31 -> 28 in Feb).
 */
function resolveAnniversaryDate(year: number, month: number, anniversaryDay: number): string {
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return formatIsoDate(year, month, Math.min(anniversaryDay, lastDay));
}
