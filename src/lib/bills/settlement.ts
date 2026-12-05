import type Decimal from 'decimal.js';
import { roundMoney, ZERO } from '#lib/finance/decimal';
import type {
	SettlementDestination,
	SettlementMemberBalance,
	SettlementPayment,
	SettlementTargetKind
} from './types';

interface DebtorState {
	memberId: number;
	remaining: Decimal;
}

interface DestinationState {
	kind: SettlementTargetKind;
	label: string;
	paymentMethodId: number | null;
	targetMemberId: number | null;
	ownerMemberId: number | null;
	remaining: Decimal;
}

/**
 * Match positive member balances to external bills/cards (prioritizing card owners) and member reimbursements.
 */
export function computeSettlementPayments(
	balances: readonly SettlementMemberBalance[],
	destinations: readonly SettlementDestination[]
): SettlementPayment[] {
	const debtors: DebtorState[] = [];
	const debtorByMemberId = new Map<number, DebtorState>();

	for (const item of balances) {
		const rounded = roundMoney(item.netBalance);
		if (rounded.gt(ZERO)) {
			const state: DebtorState = { memberId: item.memberId, remaining: rounded };
			debtors.push(state);
			debtorByMemberId.set(item.memberId, state);
		}
	}

	const destStates: DestinationState[] = [];
	for (const dest of destinations) {
		const rounded = roundMoney(dest.amount);
		if (rounded.gt(ZERO)) {
			destStates.push({
				kind: dest.kind,
				label: dest.label,
				paymentMethodId: dest.paymentMethodId,
				targetMemberId: dest.targetMemberId,
				ownerMemberId: dest.ownerMemberId,
				remaining: rounded
			});
		}
	}

	const payments: SettlementPayment[] = [];

	// Pass 1: let payment method owners fund their own cards/accounts first
	for (const dest of destStates) {
		if (dest.kind !== 'PAYMENT_METHOD' || dest.ownerMemberId === null) {
			continue;
		}
		const owner = debtorByMemberId.get(dest.ownerMemberId);
		if (owner && owner.remaining.gt(ZERO) && dest.remaining.gt(ZERO)) {
			allocatePayment(owner, dest, payments);
		}
	}

	// Pass 2: greedily match remaining positive balances to remaining destinations
	const remainingDebtors = debtors
		.filter((d) => d.remaining.gt(ZERO))
		.sort((a, b) => {
			const diff = b.remaining.cmp(a.remaining);
			return diff !== 0 ? diff : a.memberId - b.memberId;
		});

	const remainingDests = destStates
		.filter((d) => d.remaining.gt(ZERO))
		.sort((a, b) => {
			const diff = b.remaining.cmp(a.remaining);
			return diff !== 0 ? diff : a.label.localeCompare(b.label, 'pt-BR');
		});

	let debtorIndex = 0;
	let destIndex = 0;

	while (debtorIndex < remainingDebtors.length && destIndex < remainingDests.length) {
		const debtor = remainingDebtors[debtorIndex];
		const dest = remainingDests[destIndex];
		allocatePayment(debtor, dest, payments);

		if (debtor.remaining.lte(ZERO)) {
			debtorIndex += 1;
		}
		if (dest.remaining.lte(ZERO)) {
			destIndex += 1;
		}
	}

	return payments.sort((a, b) => {
		const memberDiff = a.fromMemberId - b.fromMemberId;
		return memberDiff !== 0 ? memberDiff : a.targetLabel.localeCompare(b.targetLabel, 'pt-BR');
	});
}

/**
 * Allocate the minimum remaining amount between a debtor and a destination into `payments`.
 */
function allocatePayment(
	debtor: DebtorState,
	dest: DestinationState,
	payments: SettlementPayment[]
): void {
	const amount = roundMoney(
		debtor.remaining.lte(dest.remaining) ? debtor.remaining : dest.remaining
	);
	if (!amount.gt(ZERO)) {
		return;
	}

	payments.push({
		fromMemberId: debtor.memberId,
		targetKind: dest.kind,
		targetLabel: dest.label,
		targetPaymentMethodId: dest.paymentMethodId,
		targetMemberId: dest.targetMemberId,
		amount
	});

	debtor.remaining = roundMoney(debtor.remaining.minus(amount));
	dest.remaining = roundMoney(dest.remaining.minus(amount));
}
