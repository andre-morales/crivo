import type Decimal from 'decimal.js';
import { d, HUNDRED, roundMoney, sum, ZERO } from '#lib/finance/decimal';
import type { WeightedParticipant } from './types';

interface CentRemainderEntry {
	memberId: number;
	baseCents: Decimal;
	fraction: Decimal;
}

/**
 * Split `totalAmount` across weighted participants so shares are cent-exact and sum to `roundMoney(totalAmount)`.
 */
export function allocateByWeights(
	totalAmount: Decimal,
	participants: readonly WeightedParticipant[]
): Map<number, Decimal> {
	if (totalAmount.isNegative()) {
		throw new Error('Cannot allocate a negative amount');
	}
	if (participants.length === 0) {
		throw new Error('At least one participant is required to split an amount');
	}

	const seenMembers = new Set<number>();
	for (const participant of participants) {
		if (seenMembers.has(participant.memberId)) {
			throw new Error(`Duplicate participant memberId ${participant.memberId}`);
		}
		if (!participant.weight.gt(ZERO)) {
			throw new Error(
				`Participant ${participant.memberId} weight must be positive, got ${participant.weight.toFixed()}`
			);
		}
		seenMembers.add(participant.memberId);
	}

	const totalCents = roundMoney(totalAmount).times(HUNDRED);
	const totalWeight = sum(participants.map((p) => p.weight));

	// Work in integer cents using Largest Remainder Method so Σ allocated === totalCents exactly
	const entries: CentRemainderEntry[] = participants.map((participant) => {
		const exactCents = totalCents.times(participant.weight).div(totalWeight);
		const baseCents = exactCents.floor();
		return {
			memberId: participant.memberId,
			baseCents,
			fraction: exactCents.minus(baseCents)
		};
	});

	const allocatedBaseCents = sum(entries.map((entry) => entry.baseCents));
	let remainingCents = totalCents.minus(allocatedBaseCents).toNumber();

	const sortedForRemainder = [...entries].sort((a, b) => {
		const fractionDiff = b.fraction.cmp(a.fraction);
		if (fractionDiff !== 0) {
			return fractionDiff;
		}
		return a.memberId - b.memberId;
	});

	const bonusCentsByMember = new Map<number, number>();
	for (const entry of sortedForRemainder) {
		if (remainingCents <= 0) {
			break;
		}
		bonusCentsByMember.set(entry.memberId, 1);
		remainingCents -= 1;
	}

	const allocations = new Map<number, Decimal>();
	for (const entry of entries) {
		const bonus = bonusCentsByMember.get(entry.memberId) ?? 0;
		const finalCents = entry.baseCents.plus(d(bonus));
		allocations.set(entry.memberId, finalCents.div(HUNDRED));
	}

	return allocations;
}
