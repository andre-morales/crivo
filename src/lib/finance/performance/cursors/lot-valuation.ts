/**
 * Shared open-lot pricing and regressive IR helper for FIFO daily asset cursors.
 */
import type Decimal from 'decimal.js';
import type { TaxRegime } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '../../decimal';
import type { OpenLot } from '../../ledger/core';
import { estimatePositionTax } from '../../tax';
import type { GrossNetValue } from '../types';

export const ZERO_GROSS_NET: GrossNetValue = { gross: ZERO, net: ZERO };

/**
 * Price open FIFO lots via `resolveLotGross` in a single pass and return
 * consolidated gross and net-of-IR values as of `asOfDate`.
 */
export function valueOpenLots(
	openLots: readonly OpenLot[],
	resolveLotGross: (lot: OpenLot) => Decimal,
	taxRegime: TaxRegime,
	asOfDate: IsoDate
): GrossNetValue {
	if (openLots.length === 0) return ZERO_GROSS_NET;

	let gross = ZERO;
	const taxInputs = openLots.map((lot) => {
		const currentValue = resolveLotGross(lot);
		gross = gross.plus(currentValue);
		return {
			txId: lot.txId,
			date: lot.date,
			remainingCostBasis: lot.costBasis,
			currentValue,
			taxAlreadyPaid: lot.taxAlreadyPaid
		};
	});

	const net = estimatePositionTax(taxInputs, taxRegime, asOfDate).totalNetValue;
	return { gross, net };
}
