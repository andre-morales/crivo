/**
 * Monotonic daily valuation cursor for Renda Variável assets (FII, ETF, Ação).
 */
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '../../decimal';
import type { LedgerTransaction } from '../../ledger/core';
import { WeightedAverageCursor } from '../../ledger/weighted-average-cursor';
import { estimatePositionTax } from '../../tax';
import { adjustQuoteForSubsequentSplits, ValuationCursor } from '../../valuation';
import type { AssetDailyCursor, DailyAssetValuation, PerformanceAssetInput } from '../types';

/**
 * Stateful daily cursor combining Preço Médio Ponderado state, market quotes,
 * and split adjustments for a single FII, ETF, or Ação asset.
 */
export class VariableIncomeDailyCursor implements AssetDailyCursor {
	private readonly taxRegime: TaxRegime;
	private readonly ledgerCursor: WeightedAverageCursor;
	private readonly valuationCursor: ValuationCursor;
	private readonly splitEvents: readonly LedgerTransaction[];

	/**
	 * Initialize a Renda Variável daily cursor up to `asOfDate`.
	 */
	public constructor(asset: PerformanceAssetInput, asOfDate: IsoDate) {
		this.taxRegime = asset.taxRegime;
		this.ledgerCursor = new WeightedAverageCursor(asset.transactions, asOfDate);
		this.valuationCursor = new ValuationCursor(asset.marketValuations);
		this.splitEvents = asset.transactions
			.filter((tx) => tx.type === 'SPLIT' && tx.splitRatio)
			.sort((a, b) => a.date.localeCompare(b.date));
	}

	/**
	 * Advance the ledger and market quote cursors to `date` and return split-adjusted
	 * gross/net valuations (falling back to remaining cost basis when unquoted),
	 * or `null` when the position is closed.
	 */
	public sampleAt(date: IsoDate): DailyAssetValuation | null {
		const latestVal = this.valuationCursor.sampleAt(date);
		const state = this.ledgerCursor.sampleAt(date);
		if (state.openQuantity.lte(ZERO)) return null;

		const hasMarketData = latestVal !== null;
		const gross = latestVal
			? state.openQuantity.times(adjustQuoteForSubsequentSplits(latestVal, this.splitEvents, date))
			: state.remainingCostBasis;

		const net = estimatePositionTax(
			[
				{
					txId: 0,
					date: state.firstBuyDate ?? date,
					remainingCostBasis: state.remainingCostBasis,
					currentValue: gross
				}
			],
			this.taxRegime,
			date
		).totalNetValue;

		const value = { gross, net };
		return {
			curve: value,
			market: value,
			hasMarketData,
			isEstimated: false
		};
	}
}
