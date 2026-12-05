import type Decimal from 'decimal.js';
import { ONE, ZERO } from '#lib/finance/decimal';
import { allocateByWeights } from './split';
import type { InstallmentSlice, WeightedParticipant } from './types';
import { addMonths, type YearMonth } from './year-month';

/**
 * Generate cent-exact monthly installment slices across consecutive months starting at `firstReferenceMonth`.
 */
export function generateInstallmentSchedule(
	totalAmount: Decimal,
	installmentCount: number,
	firstReferenceMonth: YearMonth
): InstallmentSlice[] {
	if (!Number.isInteger(installmentCount) || installmentCount < 1) {
		throw new Error(`Installment count must be a positive integer, got ${installmentCount}`);
	}
	if (!totalAmount.gt(ZERO)) {
		throw new Error('Installment total amount must be positive');
	}

	const slots: WeightedParticipant[] = Array.from({ length: installmentCount }, (_, index) => ({
		memberId: index + 1,
		weight: ONE
	}));
	const allocated = allocateByWeights(totalAmount, slots);

	const slices: InstallmentSlice[] = [];
	for (let index = 0; index < installmentCount; index += 1) {
		const installmentNumber = index + 1;
		slices.push({
			installmentNumber,
			installmentTotal: installmentCount,
			referenceMonth: addMonths(firstReferenceMonth, index),
			amount: allocated.get(installmentNumber) ?? ZERO
		});
	}

	return slices;
}
