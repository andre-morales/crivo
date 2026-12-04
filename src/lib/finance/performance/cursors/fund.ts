/**
 * Monotonic daily valuation cursor for Fundos de Investimento.
 */
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { LotFifoCursor } from '../../ledger/lot-fifo-cursor';
import { ValuationCursor } from '../../valuation';
import type { AssetDailyCursor, DailyAssetValuation, PerformanceAssetInput } from '../types';
import { valueOpenLots } from './lot-valuation';

/**
 * Stateful daily cursor combining LOT_FIFO open lots (including prepaid come-cotas
 * credits) and quota valuation snapshots for a single Fundo asset.
 */
export class FundDailyCursor implements AssetDailyCursor {
	private readonly taxRegime: TaxRegime;
	private readonly lotCursor: LotFifoCursor;
	private readonly valuationCursor: ValuationCursor;

	/**
	 * Initialize a Fundo daily cursor up to `asOfDate`.
	 */
	public constructor(asset: PerformanceAssetInput, asOfDate: IsoDate) {
		this.taxRegime = asset.taxRegime;
		this.lotCursor = new LotFifoCursor(asset.transactions, asOfDate);
		this.valuationCursor = new ValuationCursor(asset.marketValuations);
	}

	/**
	 * Advance the ledger and quota cursors to `date` and return gross/net valuations
	 * (falling back to lot cost basis when unquoted), or `null` when closed.
	 */
	public sampleAt(date: IsoDate): DailyAssetValuation | null {
		const latestVal = this.valuationCursor.sampleAt(date);
		const openLots = this.lotCursor.sampleAt(date);
		if (openLots.length === 0) return null;

		const unitPrice = latestVal ? latestVal.unitPrice : null;
		const value = valueOpenLots(
			openLots,
			(lot) => (unitPrice ? lot.quantity.times(unitPrice) : lot.costBasis),
			this.taxRegime,
			date
		);

		return {
			curve: value,
			market: value,
			hasMarketData: unitPrice !== null,
			isEstimated: false
		};
	}
}
