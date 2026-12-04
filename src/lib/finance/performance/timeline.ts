/**
 * Performance timeline builder and stateful daily portfolio totals accumulator.
 */
import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { ZERO, zeroArray } from '../decimal';
import { listBusinessDays } from '../fixed-income/calendar';
import type { LedgerTransaction } from '../ledger/core';
import type { AssetDailyCursor, DailyPortfolioTotals, PerformanceAssetInput } from './types';

/**
 * Build a deduplicated ascending array of sample dates spanning from the
 * earliest transaction date on or before `asOfDate` through `asOfDate`.
 */
export function buildPerformanceTimeline(
	assets: readonly PerformanceAssetInput[],
	asOfDate: IsoDate
): IsoDate[] {
	let earliestDate: IsoDate | null = null;
	for (const asset of assets) {
		for (const tx of asset.transactions) {
			if (tx.date <= asOfDate && (earliestDate === null || tx.date < earliestDate)) {
				earliestDate = tx.date;
			}
		}
	}

	if (!earliestDate || earliestDate >= asOfDate) return [];

	const dateSet = new Set<IsoDate>([earliestDate, asOfDate]);
	for (const bizDay of listBusinessDays(earliestDate, asOfDate)) {
		dateSet.add(bizDay);
	}
	for (const asset of assets) {
		for (const tx of asset.transactions) {
			if (tx.date >= earliestDate && tx.date <= asOfDate) {
				dateSet.add(tx.date);
			}
		}
		for (const val of asset.marketValuations) {
			if (val.date >= earliestDate && val.date <= asOfDate) {
				dateSet.add(val.date);
			}
		}
	}

	return [...dateSet].sort();
}

/**
 * Stateful accumulator collecting daily Curva/Mercado values and external
 * cash flows across all portfolio assets on a shared ascending timeline.
 */
export class DailyPortfolioAccumulator {
	private readonly dates: readonly IsoDate[];
	private readonly dateIndexByIso: Map<IsoDate, number>;
	private readonly asOfDate: IsoDate;
	private readonly curveGross: Decimal[];
	private readonly curveNet: Decimal[];
	private readonly marketGross: Decimal[];
	private readonly marketNet: Decimal[];
	private readonly cashIn: Decimal[];
	private readonly cashOutGross: Decimal[];
	private readonly cashOutNet: Decimal[];
	private hasMarketData = false;
	private isPortfolioEstimated = false;

	/**
	 * Initialize zero-filled daily tracking series aligned to `dates`.
	 */
	public constructor(dates: readonly IsoDate[], asOfDate: IsoDate) {
		this.dates = dates;
		this.asOfDate = asOfDate;
		this.dateIndexByIso = new Map<IsoDate, number>();
		for (let i = 0; i < dates.length; i++) {
			this.dateIndexByIso.set(dates[i], i);
		}

		const len = dates.length;
		this.curveGross = zeroArray(len);
		this.curveNet = zeroArray(len);
		this.marketGross = zeroArray(len);
		this.marketNet = zeroArray(len);
		this.cashIn = zeroArray(len);
		this.cashOutGross = zeroArray(len);
		this.cashOutNet = zeroArray(len);
	}

	/**
	 * Accumulate daily external cash inflows and outflows for a single asset's ledger.
	 */
	public recordCashFlows(transactions: readonly LedgerTransaction[]): void {
		for (const tx of transactions) {
			if (tx.date > this.asOfDate) continue;
			const idx = this.dateIndexByIso.get(tx.date);
			if (idx === undefined) continue;

			const gross = tx.grossAmount;
			const tax = tx.taxAmount ?? ZERO;
			const fee = tx.feeAmount ?? ZERO;

			switch (tx.type) {
				case 'BUY':
					this.cashIn[idx] = this.cashIn[idx].plus(gross).plus(fee);
					break;
				case 'SELL':
				case 'MATURITY':
				case 'COUPON':
				case 'DIVIDEND':
				case 'JCP':
				case 'AMORTIZATION':
					this.cashOutGross[idx] = this.cashOutGross[idx].plus(gross).minus(fee);
					this.cashOutNet[idx] = this.cashOutNet[idx].plus(gross).minus(tax).minus(fee);
					break;
				case 'COME_COTAS':
					// Gross TWR treats come-cotas as a tax withdrawal so gross return stays pre-tax
					this.cashOutGross[idx] = this.cashOutGross[idx].plus(tax);
					break;
				case 'SPLIT':
					break;
			}
		}
	}

	/**
	 * Step an asset's daily valuation cursor across the full timeline and fold
	 * its Curva and Mercado gross/net contributions into portfolio totals.
	 */
	public recordDailyValues(cursor: AssetDailyCursor): void {
		for (let i = 0; i < this.dates.length; i++) {
			const sample = cursor.sampleAt(this.dates[i]);
			if (!sample) continue;

			if (sample.hasMarketData) this.hasMarketData = true;
			if (sample.isEstimated) this.isPortfolioEstimated = true;

			this.curveGross[i] = this.curveGross[i].plus(sample.curve.gross);
			this.curveNet[i] = this.curveNet[i].plus(sample.curve.net);
			this.marketGross[i] = this.marketGross[i].plus(sample.market.gross);
			this.marketNet[i] = this.marketNet[i].plus(sample.market.net);
		}
	}

	/**
	 * Finalize accumulated daily series and flags into a `DailyPortfolioTotals` object.
	 */
	public toTotals(): DailyPortfolioTotals {
		return {
			curveGross: this.curveGross,
			curveNet: this.curveNet,
			marketGross: this.marketGross,
			marketNet: this.marketNet,
			cashIn: this.cashIn,
			cashOutGross: this.cashOutGross,
			cashOutNet: this.cashOutNet,
			hasMarketData: this.hasMarketData,
			isPortfolioEstimated: this.isPortfolioEstimated
		};
	}
}
