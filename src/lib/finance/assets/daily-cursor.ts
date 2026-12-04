/**
 * Factory dispatching each portfolio asset to its class-specific daily valuation cursor.
 */
import type { IsoDate } from '#lib/utils/date';
import type { MarketData } from '../market-data';
import { FixedIncomeDailyCursor } from './fixed-income/daily-cursor';
import { FundDailyCursor } from './funds/daily-cursor';
import type { AssetDailyCursor, AssetHistoryInput } from './types';
import { VariableIncomeDailyCursor } from './variable-income/daily-cursor';

/**
 * Instantiate the appropriate monotonic daily valuation cursor for `asset` up to `asOfDate`.
 */
export function createAssetDailyCursor(
	asset: AssetHistoryInput,
	asOfDate: IsoDate,
	marketData?: MarketData
): AssetDailyCursor {
	if (asset.assetClass === 'RENDA_FIXA' && asset.terms) {
		return new FixedIncomeDailyCursor(asset.terms, asset, asOfDate, marketData);
	}
	if (asset.assetClass === 'FUNDO') {
		return new FundDailyCursor(asset, asOfDate);
	}
	return new VariableIncomeDailyCursor(asset, asOfDate);
}
