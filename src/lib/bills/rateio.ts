import type Decimal from 'decimal.js';
import { roundMoney, sum, ZERO } from '#lib/finance/decimal';
import { applyIncomeCaps } from './cap';
import { computeSettlementPayments } from './settlement';
import { allocateByWeights } from './split';
import type {
	CapMemberInput,
	RateioEntryInput,
	RateioEvaluationResult,
	RateioMemberInput,
	RateioMemberPaymentSummary,
	RateioMemberResult,
	RateioPaymentMethodBreakdown,
	RateioPaymentMethodInput,
	SettlementDestination,
	SettlementMemberBalance,
	SettlementPayment
} from './types';

interface MemberAccumulator {
	member: RateioMemberInput;
	householdBillsShare: Decimal;
	cardSharedShare: Decimal;
	directSharedShare: Decimal;
	sharedGross: Decimal;
	inflowCredit: Decimal;
	personalTotal: Decimal;
	totalAbates: Decimal;
	cashInflowsReceived: Decimal;
	abatesByMethod: Map<number | null, Decimal>;
	owedByMethod: Map<number | null, Decimal>;
	externalOwedByMethod: Map<number | null, Decimal>;
}

interface MethodAccumulator {
	method: RateioPaymentMethodInput;
	totalAmount: Decimal;
	memberShares: Map<number, Decimal>;
}

/**
 * Evaluate a monthly rateio cycle under the external-bill pool model:
 * household bills and card expenses create shared/personal obligations to settle,
 * while direct/VR/VA expenses generate abates for the member who paid them.
 * Produces both simplified person-to-person transfers (netting owned bills)
 * and detailed per-bucket settlement payments.
 */
export function evaluateCycleRateio(input: {
	members: readonly RateioMemberInput[];
	paymentMethods: readonly RateioPaymentMethodInput[];
	entries: readonly RateioEntryInput[];
}): RateioEvaluationResult {
	const memberMap = new Map<number, MemberAccumulator>();
	for (const member of input.members) {
		memberMap.set(member.id, createMemberAccumulator(member));
	}

	const methodInputMap = new Map(input.paymentMethods.map((method) => [method.id, method]));
	const methodBreakdownMap = new Map<number, MethodAccumulator>();
	for (const method of input.paymentMethods) {
		methodBreakdownMap.set(method.id, {
			method,
			totalAmount: ZERO,
			memberShares: new Map()
		});
	}

	const ownedExternalBillsByMember = new Map<number, Decimal>();
	let unlinkedExternalBills = ZERO;

	let totalSharedGross = ZERO;
	let totalInflows = ZERO;
	let totalPersonal = ZERO;
	let totalExternalBills = ZERO;
	let totalAbates = ZERO;
	let pendingEntryCount = 0;

	for (const entry of input.entries) {
		if (entry.status === 'PENDING') {
			pendingEntryCount += 1;
			continue;
		}

		const payer = getMemberAccumulator(memberMap, entry.paidByMemberId);
		const roundedAmount = roundMoney(entry.amount);
		const allocations = allocateByWeights(roundedAmount, entry.participants);

		if (entry.kind === 'CASH_INFLOW') {
			totalInflows = totalInflows.plus(roundedAmount);
			payer.cashInflowsReceived = payer.cashInflowsReceived.plus(roundedAmount);
			for (const [memberId, share] of allocations) {
				const participant = getMemberAccumulator(memberMap, memberId);
				participant.inflowCredit = participant.inflowCredit.plus(share);
			}
			continue;
		}

		if (entry.kind === 'DIRECT_EXPENSE') {
			totalAbates = totalAbates.plus(roundedAmount);
			payer.totalAbates = payer.totalAbates.plus(roundedAmount);
			addToDecimalMap(payer.abatesByMethod, entry.paymentMethodId, roundedAmount);
		} else {
			totalExternalBills = totalExternalBills.plus(roundedAmount);
			const externalMethod =
				entry.paymentMethodId === null ? undefined : methodInputMap.get(entry.paymentMethodId);
			if (externalMethod && memberMap.has(externalMethod.ownerMemberId)) {
				addToDecimalMap(ownedExternalBillsByMember, externalMethod.ownerMemberId, roundedAmount);
			} else {
				unlinkedExternalBills = unlinkedExternalBills.plus(roundedAmount);
			}
		}

		const methodAcc =
			entry.paymentMethodId === null ? undefined : methodBreakdownMap.get(entry.paymentMethodId);
		if (methodAcc) {
			methodAcc.totalAmount = methodAcc.totalAmount.plus(roundedAmount);
		}

		for (const [memberId, share] of allocations) {
			const participant = getMemberAccumulator(memberMap, memberId);
			addToDecimalMap(participant.owedByMethod, entry.paymentMethodId, share);
			if (entry.kind !== 'DIRECT_EXPENSE') {
				addToDecimalMap(participant.externalOwedByMethod, entry.paymentMethodId, share);
			}
			if (methodAcc) {
				addToDecimalMap(methodAcc.memberShares, memberId, share);
			}

			if (entry.splitScope === 'PERSONAL') {
				totalPersonal = totalPersonal.plus(share);
				participant.personalTotal = participant.personalTotal.plus(share);
			} else {
				totalSharedGross = totalSharedGross.plus(share);
				participant.sharedGross = participant.sharedGross.plus(share);
				addSharedBucketShare(participant, entry.kind, share);
			}
		}
	}

	const participatingInputs: CapMemberInput[] = [];
	for (const acc of memberMap.values()) {
		if (acc.member.participates) {
			participatingInputs.push({
				memberId: acc.member.id,
				sharedBeforeCap: roundMoney(acc.sharedGross.minus(acc.inflowCredit)),
				income: acc.member.income,
				incomeCapPercent: acc.member.incomeCapPercent,
				redistributionWeight: acc.member.defaultWeight
			});
		}
	}

	const capEvaluation = applyIncomeCaps(participatingInputs);
	const capByMemberId = new Map(capEvaluation.members.map((result) => [result.memberId, result]));

	const memberResults: RateioMemberResult[] = input.members.map((member) => {
		const acc = memberMap.get(member.id)!;
		const sharedBeforeCap = roundMoney(acc.sharedGross.minus(acc.inflowCredit));
		const cap = capByMemberId.get(member.id);

		const capLimit = cap?.capLimit ?? null;
		const capRelief = cap?.capRelief ?? ZERO;
		const capSurcharge = cap?.capSurcharge ?? ZERO;
		const sharedAfterCap = cap?.sharedAfterCap ?? sharedBeforeCap;
		const wasCapped = cap?.wasCapped ?? false;

		const totalResponsibility = roundMoney(sharedAfterCap.plus(acc.personalTotal));
		const netBalance = roundMoney(
			totalResponsibility.minus(acc.totalAbates).plus(acc.cashInflowsReceived)
		);

		return {
			memberId: member.id,
			memberName: member.name,
			householdBillsShare: roundMoney(acc.householdBillsShare),
			cardSharedShare: roundMoney(acc.cardSharedShare),
			directSharedShare: roundMoney(acc.directSharedShare),
			sharedGross: roundMoney(acc.sharedGross),
			inflowCredit: roundMoney(acc.inflowCredit),
			sharedBeforeCap,
			capLimit,
			capRelief,
			capSurcharge,
			sharedAfterCap,
			wasCapped,
			personalTotal: roundMoney(acc.personalTotal),
			totalResponsibility,
			totalAbates: roundMoney(acc.totalAbates),
			cashInflowsReceived: roundMoney(acc.cashInflowsReceived),
			netBalance,
			abatesByMethod: toPaymentSummaryList(acc.abatesByMethod, methodInputMap),
			owedByMethod: toPaymentSummaryList(acc.owedByMethod, methodInputMap)
		};
	});

	const payments = buildSimplifiedPayments(
		memberResults,
		ownedExternalBillsByMember,
		unlinkedExternalBills
	);
	const detailedPayments = buildDetailedPayments(memberResults, memberMap, methodInputMap);
	const paymentMethods = buildMethodBreakdowns(input.paymentMethods, methodBreakdownMap, memberMap);

	return {
		totalSharedGross: roundMoney(totalSharedGross),
		totalInflows: roundMoney(totalInflows),
		totalPersonal: roundMoney(totalPersonal),
		totalExternalBills: roundMoney(totalExternalBills),
		totalAbates: roundMoney(totalAbates),
		pendingEntryCount,
		unabsorbedExcess: capEvaluation.unabsorbedExcess,
		allMembersCapped: capEvaluation.allMembersCapped,
		members: memberResults,
		paymentMethods,
		payments,
		detailedPayments
	};
}

/**
 * Build uncollapsed per-bucket external payments paired with net cross-bucket peer adjustments.
 */
function buildDetailedPayments(
	memberResults: readonly RateioMemberResult[],
	memberMap: Map<number, MemberAccumulator>,
	methodMap: Map<number, RateioPaymentMethodInput>
): SettlementPayment[] {
	const externalPayments: SettlementPayment[] = [];
	const peerBalances: SettlementMemberBalance[] = [];
	const peerDestinations: SettlementDestination[] = [];

	for (const member of memberResults) {
		const acc = memberMap.get(member.memberId);
		if (!acc) {
			continue;
		}

		for (const [paymentMethodId, amount] of acc.externalOwedByMethod.entries()) {
			const rounded = roundMoney(amount);
			if (!rounded.gt(ZERO)) {
				continue;
			}
			const isUnlinked = paymentMethodId === null;
			externalPayments.push({
				fromMemberId: member.memberId,
				targetKind: isUnlinked ? 'UNLINKED_BILLS' : 'PAYMENT_METHOD',
				targetLabel: isUnlinked
					? 'Contas sem meio vinculado'
					: (methodMap.get(paymentMethodId)?.name ?? `Meio #${paymentMethodId}`),
				targetPaymentMethodId: paymentMethodId,
				targetMemberId: null,
				amount: rounded
			});
		}

		const externalTotal = roundMoney(sum(acc.externalOwedByMethod.values()));
		const peerAdjustment = roundMoney(member.netBalance.minus(externalTotal));

		if (peerAdjustment.gt(ZERO)) {
			peerBalances.push({ memberId: member.memberId, netBalance: peerAdjustment });
		} else if (peerAdjustment.isNegative()) {
			peerDestinations.push({
				kind: 'MEMBER_REIMBURSEMENT',
				label: member.memberName,
				paymentMethodId: null,
				targetMemberId: member.memberId,
				ownerMemberId: null,
				amount: peerAdjustment.abs()
			});
		}
	}

	const peerPayments = computeSettlementPayments(peerBalances, peerDestinations);

	return [...externalPayments, ...peerPayments].sort((a, b) => {
		const memberDiff = a.fromMemberId - b.fromMemberId;
		if (memberDiff !== 0) {
			return memberDiff;
		}
		const aIsPeer = a.targetKind === 'MEMBER_REIMBURSEMENT' ? 1 : 0;
		const bIsPeer = b.targetKind === 'MEMBER_REIMBURSEMENT' ? 1 : 0;
		if (aIsPeer !== bIsPeer) {
			return aIsPeer - bIsPeer;
		}
		return a.targetLabel.localeCompare(b.targetLabel, 'pt-BR');
	});
}

/**
 * Build minimum person-to-person Pix transfers by netting each member's economic balance
 * against the external bills/cards they own so no owner transfers to themselves.
 */
function buildSimplifiedPayments(
	memberResults: readonly RateioMemberResult[],
	ownedExternalBillsByMember: Map<number, Decimal>,
	unlinkedExternalBills: Decimal
): SettlementPayment[] {
	const balances: SettlementMemberBalance[] = [];
	const destinations: SettlementDestination[] = [];

	for (const member of memberResults) {
		const ownedBills = roundMoney(ownedExternalBillsByMember.get(member.memberId) ?? ZERO);
		const cashFlowNet = roundMoney(member.netBalance.minus(ownedBills));

		if (cashFlowNet.gt(ZERO)) {
			balances.push({ memberId: member.memberId, netBalance: cashFlowNet });
		} else if (cashFlowNet.isNegative()) {
			destinations.push({
				kind: 'MEMBER_REIMBURSEMENT',
				label: member.memberName,
				paymentMethodId: null,
				targetMemberId: member.memberId,
				ownerMemberId: null,
				amount: cashFlowNet.abs()
			});
		}
	}

	const roundedUnlinked = roundMoney(unlinkedExternalBills);
	if (roundedUnlinked.gt(ZERO)) {
		destinations.push({
			kind: 'UNLINKED_BILLS',
			label: 'Contas sem meio vinculado',
			paymentMethodId: null,
			targetMemberId: null,
			ownerMemberId: null,
			amount: roundedUnlinked
		});
	}

	return computeSettlementPayments(balances, destinations);
}

/**
 * Initialize zeroed accumulators for a cycle member.
 */
function createMemberAccumulator(member: RateioMemberInput): MemberAccumulator {
	return {
		member,
		householdBillsShare: ZERO,
		cardSharedShare: ZERO,
		directSharedShare: ZERO,
		sharedGross: ZERO,
		inflowCredit: ZERO,
		personalTotal: ZERO,
		totalAbates: ZERO,
		cashInflowsReceived: ZERO,
		abatesByMethod: new Map(),
		owedByMethod: new Map(),
		externalOwedByMethod: new Map()
	};
}

/**
 * Look up a member accumulator or throw a clear error if an entry references an unknown member.
 */
function getMemberAccumulator(
	memberMap: Map<number, MemberAccumulator>,
	memberId: number
): MemberAccumulator {
	const found = memberMap.get(memberId);
	if (!found) {
		throw new Error(`Unknown memberId ${memberId} in rateio evaluation`);
	}
	return found;
}

/**
 * Add a shared expense slice to its corresponding category bucket.
 */
function addSharedBucketShare(
	participant: MemberAccumulator,
	kind: Exclude<RateioEntryInput['kind'], 'CASH_INFLOW'>,
	share: Decimal
): void {
	switch (kind) {
		case 'HOUSEHOLD_BILL':
			participant.householdBillsShare = participant.householdBillsShare.plus(share);
			break;
		case 'CARD_EXPENSE':
			participant.cardSharedShare = participant.cardSharedShare.plus(share);
			break;
		case 'DIRECT_EXPENSE':
			participant.directSharedShare = participant.directSharedShare.plus(share);
			break;
	}
}

/**
 * Accumulate a Decimal delta into a keyed map.
 */
function addToDecimalMap<K>(map: Map<K, Decimal>, key: K, delta: Decimal): void {
	const current = map.get(key) ?? ZERO;
	map.set(key, current.plus(delta));
}

/**
 * Materialize sorted payment-method summaries from an accumulation map.
 */
function toPaymentSummaryList(
	source: Map<number | null, Decimal>,
	methodMap: Map<number, RateioPaymentMethodInput>
): RateioMemberPaymentSummary[] {
	const rows: RateioMemberPaymentSummary[] = [];
	for (const [paymentMethodId, amount] of source.entries()) {
		const rounded = roundMoney(amount);
		if (!rounded.gt(ZERO)) {
			continue;
		}
		const methodName =
			paymentMethodId === null
				? 'Sem meio vinculado'
				: (methodMap.get(paymentMethodId)?.name ?? `Meio #${paymentMethodId}`);
		rows.push({
			paymentMethodId,
			paymentMethodName: methodName,
			amount: rounded
		});
	}
	return rows.sort((a, b) => a.paymentMethodName.localeCompare(b.paymentMethodName, 'pt-BR'));
}

/**
 * Build per-payment-method total and member-share breakdowns for methods with positive spend.
 */
function buildMethodBreakdowns(
	methods: readonly RateioPaymentMethodInput[],
	breakdownMap: Map<number, MethodAccumulator>,
	memberMap: Map<number, MemberAccumulator>
): RateioPaymentMethodBreakdown[] {
	const breakdowns: RateioPaymentMethodBreakdown[] = [];

	for (const method of methods) {
		const acc = breakdownMap.get(method.id);
		if (!acc?.totalAmount.gt(ZERO)) {
			continue;
		}

		const memberShares: Array<{ memberId: number; memberName: string; amount: Decimal }> = [];
		for (const [memberId, share] of acc.memberShares.entries()) {
			const rounded = roundMoney(share);
			if (rounded.gt(ZERO)) {
				memberShares.push({
					memberId,
					memberName: memberMap.get(memberId)?.member.name ?? `#${memberId}`,
					amount: rounded
				});
			}
		}

		breakdowns.push({
			paymentMethodId: method.id,
			paymentMethodName: method.name,
			kind: method.kind,
			ownerMemberId: method.ownerMemberId,
			totalAmount: roundMoney(acc.totalAmount),
			memberShares
		});
	}

	return breakdowns;
}
