/**
 * Performance timeline builder and stateful daily portfolio totals accumulator.
 */
import type Decimal from 'decimal.js';
import type { IsoDate } from '#lib/utils/date';
import { createAssetDailyCursor } from '../assets/daily-cursor';
import type { AssetDailyCursor, AssetHistoryInput } from '../assets/types';
import { listBusinessDays } from '../calendar';
import { ZERO, zeroArray } from '#lib/utils/decimal';
import type { MarketData } from '../market-data';
import type { LedgerTransaction } from '../transactions';
import type { GrossNet, ValuationTracks } from '../valuation';
import type { DailyPortfolioTotals } from './types';

/**
 * Build a deduplicated ascending array of sample dates spanning from the
 * earliest transaction date on or before `asOfDate` through `asOfDate`.
 */
export function buildPerformanceTimeline(
	assets: readonly AssetHistoryInput[],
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
	private readonly values: ValuationTracks<Decimal[]>;
	private readonly cashIn: Decimal[];
	private readonly cashOut: GrossNet<Decimal[]>;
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
		this.values = {
			curve: { gross: zeroArray(len), net: zeroArray(len) },
			market: { gross: zeroArray(len), net: zeroArray(len) }
		};
		this.cashIn = zeroArray(len);
		this.cashOut = { gross: zeroArray(len), net: zeroArray(len) };
	}

	/**
	 * Fold a single asset's cash flows and daily Curva/Mercado valuations into
	 * the consolidated portfolio totals.
	 */
	public addAsset(asset: AssetHistoryInput, marketData?: MarketData): void {
		this.recordCashFlows(asset.transactions);
		this.recordDailyValues(createAssetDailyCursor(asset, this.asOfDate, marketData));
	}

	/**
	 * Finalize accumulated daily series and flags into a `DailyPortfolioTotals` object.
	 */
	public toTotals(): DailyPortfolioTotals {
		return {
			values: this.values,
			cashIn: this.cashIn,
			cashOut: this.cashOut,
			hasMarketData: this.hasMarketData,
			isPortfolioEstimated: this.isPortfolioEstimated
		};
	}

	/**
	 * Accumulate daily external cash inflows and outflows for a single asset's ledger.
	 */
	private recordCashFlows(transactions: readonly LedgerTransaction[]): void {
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
					this.cashOut.gross[idx] = this.cashOut.gross[idx].plus(gross).minus(fee);
					this.cashOut.net[idx] = this.cashOut.net[idx].plus(gross).minus(tax).minus(fee);
					break;
				case 'COME_COTAS':
					// Gross TWR treats come-cotas as a tax withdrawal so gross return stays pre-tax
					this.cashOut.gross[idx] = this.cashOut.gross[idx].plus(tax);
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
	private recordDailyValues(cursor: AssetDailyCursor): void {
		for (let i = 0; i < this.dates.length; i++) {
			const sample = cursor.sampleAt(this.dates[i]);
			if (!sample) continue;

			if (sample.hasMarketData) this.hasMarketData = true;
			if (sample.isEstimated) this.isPortfolioEstimated = true;

			this.values.curve.gross[i] = this.values.curve.gross[i].plus(sample.curve.gross);
			this.values.curve.net[i] = this.values.curve.net[i].plus(sample.curve.net);
			this.values.market.gross[i] = this.values.market.gross[i].plus(sample.market.gross);
			this.values.market.net[i] = this.values.market.net[i].plus(sample.market.net);
		}
	}
}
