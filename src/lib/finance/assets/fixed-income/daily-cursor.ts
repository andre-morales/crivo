/**
 * Monotonic daily valuation cursor for Renda Fixa assets.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '../../decimal';
import type { MarketData } from '../../market-data';
import { estimateOpenLotsTax } from '../../tax';
import { type GrossNet, ValuationCursor } from '../../valuation';
import { LotFifoCursor } from '../ledger/lot-fifo-cursor';
import type { AssetDailyCursor, AssetHistoryInput, DailyAssetValuation } from '../types';
import { CurveCursor, type FixedIncomeTermsInput } from './curve';

const ZERO_GROSS_NET: GrossNet<Decimal> = { gross: ZERO, net: ZERO };

/**
 * Stateful daily cursor combining ANBIMA 252-day Marcação na Curva, LOT_FIFO
 * open lots, and Marcação a Mercado snapshots for a single Renda Fixa asset.
 */
export class FixedIncomeDailyCursor implements AssetDailyCursor {
	private readonly taxRegime: TaxRegime;
	private readonly curveCursor: CurveCursor;
	private readonly lotCursor: LotFifoCursor;
	private readonly valuationCursor: ValuationCursor;

	/**
	 * Initialize a Renda Fixa daily cursor up to `asOfDate`.
	 */
	public constructor(
		terms: FixedIncomeTermsInput,
		asset: AssetHistoryInput,
		asOfDate: IsoDate,
		marketData?: MarketData
	) {
		this.taxRegime = asset.taxRegime;
		this.curveCursor = new CurveCursor({
			terms,
			transactions: asset.transactions,
			maxDate: asOfDate,
			marketData
		});
		this.lotCursor = new LotFifoCursor(asset.transactions, asOfDate);
		this.valuationCursor = new ValuationCursor(asset.marketValuations);
	}

	/**
	 * Advance all underlying cursors to `date` and return Curva and Mercado
	 * gross/net valuations, or `null` when no position is open and no estimation occurred.
	 */
	public sampleAt(date: IsoDate): DailyAssetValuation | null {
		const latestVal = this.valuationCursor.sampleAt(date);
		const curveSample = this.curveCursor.sampleAt(date);
		const openLots = this.lotCursor.sampleAt(date);

		if (openLots.length === 0) {
			// Preserve estimation flags flipped while accruing up to a full sale or maturity day
			if (curveSample.isEstimated) {
				return {
					curve: ZERO_GROSS_NET,
					market: ZERO_GROSS_NET,
					hasMarketData: false,
					isEstimated: true
				};
			}
			return null;
		}

		const curveByTxId = new Map(curveSample.lots.map((lot) => [lot.txId, lot.curveValue]));
		const curveTax = estimateOpenLotsTax(
			openLots,
			(lot) => curveByTxId.get(lot.txId) ?? ZERO,
			this.taxRegime,
			date
		);
		const curve: GrossNet<Decimal> = {
			gross: curveTax.totalGrossValue,
			net: curveTax.totalNetValue
		};

		const hasMarketData = latestVal !== null;
		const market: GrossNet<Decimal> = latestVal
			? (() => {
					const marketTax = estimateOpenLotsTax(
						openLots,
						(lot) => lot.quantity.times(latestVal.unitPrice),
						this.taxRegime,
						date
					);
					return { gross: marketTax.totalGrossValue, net: marketTax.totalNetValue };
				})()
			: curve;

		return {
			curve,
			market,
			hasMarketData,
			isEstimated: curveSample.isEstimated
		};
	}
}
