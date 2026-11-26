/**
 * Shared position return calculation helpers.
 */
import type Decimal from 'decimal.js';
import { ZERO } from './decimal';

interface PositionReturnLedger {
	totalInvested: Decimal;
	totalCashReceivedNet: Decimal;
	totalSalesNet: Decimal;
}

interface PositionReturnsResult {
	totalReturn: Decimal;
	totalReturnPercent: Decimal | null;
	netTotalReturn: Decimal;
	netTotalReturnPercent: Decimal | null;
}

/**
 * Compute gross and net total return metrics using the amortization-safe identity:
 * `currentValue + cashReceivedNet + salesNet - totalInvested`.
 */
export function computePositionReturns(
	grossValue: Decimal,
	netValue: Decimal,
	ledger: PositionReturnLedger
): PositionReturnsResult {
	const returnedCash = ledger.totalCashReceivedNet.plus(ledger.totalSalesNet);
	const totalReturn = grossValue.plus(returnedCash).minus(ledger.totalInvested);
	const netTotalReturn = netValue.plus(returnedCash).minus(ledger.totalInvested);

	return {
		totalReturn,
		totalReturnPercent: ledger.totalInvested.gt(ZERO)
			? totalReturn.div(ledger.totalInvested)
			: null,
		netTotalReturn,
		netTotalReturnPercent: ledger.totalInvested.gt(ZERO)
			? netTotalReturn.div(ledger.totalInvested)
			: null
	};
}
