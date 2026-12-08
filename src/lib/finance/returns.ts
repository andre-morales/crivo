/**
 * Shared position return calculation helpers.
 */
import type Decimal from 'decimal.js';
import { ZERO } from '#lib/utils/decimal';

interface PositionReturnLedger {
	totalInvested: Decimal;
	totalCashReceivedNet: Decimal;
	totalSalesNet: Decimal;
}

interface PositionReturnsResult {
	totalReturnGross: Decimal;
	totalReturnPercentGross: Decimal | null;
	totalReturnNet: Decimal;
	totalReturnPercentNet: Decimal | null;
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
	const totalReturnGross = grossValue.plus(returnedCash).minus(ledger.totalInvested);
	const totalReturnNet = netValue.plus(returnedCash).minus(ledger.totalInvested);

	return {
		totalReturnGross,
		totalReturnPercentGross: ledger.totalInvested.gt(ZERO)
			? totalReturnGross.div(ledger.totalInvested)
			: null,
		totalReturnNet,
		totalReturnPercentNet: ledger.totalInvested.gt(ZERO)
			? totalReturnNet.div(ledger.totalInvested)
			: null
	};
}
