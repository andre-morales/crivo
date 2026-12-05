import type Decimal from 'decimal.js';
import { roundMoney, ZERO } from '#lib/finance/decimal';
import { allocateByWeights } from './split';
import type {
	CapEvaluationResult,
	CapMemberInput,
	CapMemberResult,
	WeightedParticipant
} from './types';

interface CapState {
	memberId: number;
	sharedBeforeCap: Decimal;
	capLimit: Decimal | null;
	adjustedShared: Decimal;
	capRelief: Decimal;
	capSurcharge: Decimal;
	wasCapped: boolean;
	redistributionWeight: Decimal;
}

/**
 * Apply iterative protective income caps across cycle members and redistribute excess to uncapped members.
 */
export function applyIncomeCaps(members: readonly CapMemberInput[]): CapEvaluationResult {
	if (members.length === 0) {
		return { members: [], unabsorbedExcess: ZERO, allMembersCapped: false };
	}

	const states: CapState[] = members.map((member) => {
		const roundedBefore = roundMoney(member.sharedBeforeCap);
		return {
			memberId: member.memberId,
			sharedBeforeCap: roundedBefore,
			capLimit: computeCapLimit(member.income, member.incomeCapPercent),
			adjustedShared: roundedBefore,
			capRelief: ZERO,
			capSurcharge: ZERO,
			wasCapped: false,
			redistributionWeight: member.redistributionWeight
		};
	});

	let unabsorbedExcess = ZERO;
	let allMembersCapped = false;

	// Repeat water-filling until no uncapped member breaches their income cap
	for (;;) {
		let roundExcess = ZERO;

		for (const state of states) {
			if (!state.wasCapped && state.capLimit !== null && state.adjustedShared.gt(state.capLimit)) {
				const excess = state.adjustedShared.minus(state.capLimit);
				state.adjustedShared = state.capLimit;
				state.capRelief = state.capRelief.plus(excess);
				state.wasCapped = true;
				roundExcess = roundExcess.plus(excess);
			}
		}

		if (roundExcess.lte(ZERO)) {
			break;
		}

		const uncappedParticipants: WeightedParticipant[] = states
			.filter((state) => !state.wasCapped)
			.map((state) => ({
				memberId: state.memberId,
				weight: state.redistributionWeight
			}));

		if (uncappedParticipants.length === 0) {
			unabsorbedExcess = roundMoney(roundExcess);
			allMembersCapped = true;
			break;
		}

		const redistributed = allocateByWeights(roundExcess, uncappedParticipants);
		for (const state of states) {
			const surcharge = redistributed.get(state.memberId);
			if (surcharge?.gt(ZERO)) {
				state.adjustedShared = state.adjustedShared.plus(surcharge);
				state.capSurcharge = state.capSurcharge.plus(surcharge);
			}
		}
	}

	const results: CapMemberResult[] = states.map((state) => ({
		memberId: state.memberId,
		sharedBeforeCap: state.sharedBeforeCap,
		capLimit: state.capLimit,
		capRelief: roundMoney(state.capRelief),
		capSurcharge: roundMoney(state.capSurcharge),
		sharedAfterCap: roundMoney(state.adjustedShared),
		wasCapped: state.wasCapped
	}));

	return {
		members: results,
		unabsorbedExcess,
		allMembersCapped
	};
}

/**
 * Compute a member's rounded BRL cap limit from monthly income and cap fraction, or `null` when uncapped.
 */
function computeCapLimit(income: Decimal | null, incomeCapPercent: Decimal | null): Decimal | null {
	if (income === null || incomeCapPercent === null) {
		return null;
	}
	if (income.isNegative() || !incomeCapPercent.gt(ZERO)) {
		return null;
	}
	return roundMoney(income.times(incomeCapPercent));
}
