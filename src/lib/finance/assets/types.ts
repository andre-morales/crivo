/**
 * Shared single-asset historical input and daily valuation cursor contracts.
 */
import type Decimal from 'decimal.js';
import type { AssetClass, TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import type { LedgerTransaction } from '../transactions';
import type { MarketValuationSnapshot, ValuationTracks } from '../valuation';
import type { FixedIncomeTermsInput } from './fixed-income/curve';

export interface AssetHistoryInput {
	assetId: number;
	assetClass: AssetClass;
	taxRegime: TaxRegime;
	terms: FixedIncomeTermsInput | null;
	transactions: readonly LedgerTransaction[];
	marketValuations: readonly MarketValuationSnapshot[];
}

export interface DailyAssetValuation extends ValuationTracks<Decimal> {
	hasMarketData: boolean;
	isEstimated: boolean;
}

export interface AssetDailyCursor {
	sampleAt: (date: IsoDate) => DailyAssetValuation | null;
}
