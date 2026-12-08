import type Decimal from 'decimal.js';
import { roundMoney, sum, ZERO } from '#lib/finance/decimal';
import { applyIncomeCaps } from './cap';
import { DIRECT_PAYMENT_LABEL } from './labels';
import { computeSettlementPayments } from './settlement';
import { allocateByWeights } from './split';
import type {
	CapMemberInput,
	CapMemberResult,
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

/**
 * Evaluate a monthly rateio cycle under the external-bill pool model:
 * `CREDIT` expenses create shared/personal obligations to settle,
 * while `DEBIT` buckets and direct member payments generate abates for the payer.
 * Produces both simplified person-to-person transfers (netting owned bills)
 * and detailed per-bucket settlement payments.
 */
export function evaluateCycleRateio(input: {
	members: readonly RateioMemberInput[];
	paymentMethods: readonly RateioPaymentMethodInput[];
	entries: readonly RateioEntryInput[];
}): RateioEvaluationResult {
	const accumulator = new CycleRateioAccumulator(input.members, input.paymentMethods);
	for (const entry of input.entries) {
		accumulator.addEntry(entry);
	}
	return accumulator.evaluate();
}

/**
 * Stateful accumulator folding cycle ledger entries into per-member and per-method totals
 * before applying income caps and settlement matching.
 */
class CycleRateioAccumulator {
	private readonly members: readonly RateioMemberInput[];
	private readonly paymentMethods: readonly RateioPaymentMethodInput[];
	private readonly memberMap = new Map<number, MemberAccumulator>();
	private readonly methodInputMap = new Map<number, RateioPaymentMethodInput>();
	private readonly methodBreakdownMap = new Map<number, MethodAccumulator>();
	private readonly ownedExternalBillsByMember = new Map<number, Decimal>();

	private totalSharedGross = ZERO;
	private totalInflows = ZERO;
	private totalPersonal = ZERO;
	private totalExternalBills = ZERO;
	private totalAbates = ZERO;
	private pendingEntryCount = 0;

	public constructor(
		members: readonly RateioMemberInput[],
		paymentMethods: readonly RateioPaymentMethodInput[]
	) {
		this.members = members;
		this.paymentMethods = paymentMethods;

		for (const member of members) {
			this.memberMap.set(member.id, new MemberAccumulator(member));
		}
		for (const method of paymentMethods) {
			this.methodInputMap.set(method.id, method);
			this.methodBreakdownMap.set(method.id, new MethodAccumulator(method));
		}
	}

	/**
	 * Fold a single ledger entry into cycle, member, and payment-method accumulators.
	 */
	public addEntry(entry: RateioEntryInput): void {
		if (entry.status === 'PENDING') {
			this.pendingEntryCount += 1;
			return;
		}

		const payer = this.getMember(entry.paidByMemberId);
		const roundedAmount = roundMoney(entry.amount);
		const allocations = allocateByWeights(roundedAmount, entry.participants);

		if (entry.kind === 'CASH_INFLOW') {
			this.recordCashInflow(payer, roundedAmount, allocations);
		} else {
			this.recordExpense(entry, payer, roundedAmount, allocations);
		}
	}

	/**
	 * Finalize accumulated totals, apply protective income caps, and compute settlements.
	 */
	public evaluate(): RateioEvaluationResult {
		const participatingInputs: CapMemberInput[] = [];
		for (const acc of this.memberMap.values()) {
			if (acc.member.participates) {
				participatingInputs.push(acc.toCapInput());
			}
		}

		const capEvaluation = applyIncomeCaps(participatingInputs);
		const capByMemberId = new Map(capEvaluation.members.map((result) => [result.memberId, result]));
		const memberResults = this.members.map((member) =>
			this.memberMap.get(member.id)!.toResult(capByMemberId.get(member.id), this.methodInputMap)
		);

		return {
			totalSharedGross: roundMoney(this.totalSharedGross),
			totalInflows: roundMoney(this.totalInflows),
			totalPersonal: roundMoney(this.totalPersonal),
			totalExternalBills: roundMoney(this.totalExternalBills),
			totalAbates: roundMoney(this.totalAbates),
			pendingEntryCount: this.pendingEntryCount,
			unabsorbedExcess: capEvaluation.unabsorbedExcess,
			allMembersCapped: capEvaluation.allMembersCapped,
			members: memberResults,
			paymentMethods: this.buildMethodBreakdowns(),
			payments: this.buildSimplifiedPayments(memberResults),
			detailedPayments: this.buildDetailedPayments(memberResults)
		};
	}

	private recordCashInflow(
		payer: MemberAccumulator,
		roundedAmount: Decimal,
		allocations: ReadonlyMap<number, Decimal>
	): void {
		this.totalInflows = this.totalInflows.plus(roundedAmount);
		payer.recordCashInflowReceived(roundedAmount);
		for (const [memberId, share] of allocations) {
			this.getMember(memberId).recordInflowCredit(share);
		}
	}

	private recordExpense(
		entry: RateioEntryInput,
		payer: MemberAccumulator,
		roundedAmount: Decimal,
		allocations: ReadonlyMap<number, Decimal>
	): void {
		const method =
			entry.paymentMethodId === null ? undefined : this.methodInputMap.get(entry.paymentMethodId);
		const isDirectAbate = method === undefined || method.kind === 'DEBIT';

		if (isDirectAbate) {
			this.totalAbates = this.totalAbates.plus(roundedAmount);
			payer.recordAbate(entry.paymentMethodId, roundedAmount);
		} else {
			this.totalExternalBills = this.totalExternalBills.plus(roundedAmount);
			if (this.memberMap.has(method.ownerMemberId)) {
				addToDecimalMap(this.ownedExternalBillsByMember, method.ownerMemberId, roundedAmount);
			}
		}

		const methodAcc =
			entry.paymentMethodId === null
				? undefined
				: this.methodBreakdownMap.get(entry.paymentMethodId);
		methodAcc?.recordSpend(roundedAmount);

		for (const [memberId, share] of allocations) {
			const participant = this.getMember(memberId);
			if (!isDirectAbate) {
				participant.recordExternalOwed(entry.paymentMethodId, share);
			}
			methodAcc?.recordMemberShare(memberId, share);

			if (entry.splitScope === 'PERSONAL') {
				this.totalPersonal = this.totalPersonal.plus(share);
				participant.recordPersonalShare(share);
			} else {
				this.totalSharedGross = this.totalSharedGross.plus(share);
				participant.recordSharedShare(entry.paymentMethodId, share);
			}
		}
	}

	private getMember(memberId: number): MemberAccumulator {
		const found = this.memberMap.get(memberId);
		if (!found) {
			throw new Error(`Unknown memberId ${memberId} in rateio evaluation`);
		}
		return found;
	}

	/**
	 * Build uncollapsed per-bucket external payments paired with net cross-bucket peer adjustments.
	 */
	private buildDetailedPayments(memberResults: readonly RateioMemberResult[]): SettlementPayment[] {
		const externalPayments: SettlementPayment[] = [];
		const peerBalances: SettlementMemberBalance[] = [];
		const peerDestinations: SettlementDestination[] = [];

		for (const member of memberResults) {
			const acc = this.memberMap.get(member.memberId);
			if (!acc) {
				continue;
			}

			externalPayments.push(...acc.buildExternalPayments(this.methodInputMap));

			const peerAdjustment = roundMoney(member.netBalance.minus(acc.getExternalOwedTotal()));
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
	private buildSimplifiedPayments(
		memberResults: readonly RateioMemberResult[]
	): SettlementPayment[] {
		const balances: SettlementMemberBalance[] = [];
		const destinations: SettlementDestination[] = [];

		for (const member of memberResults) {
			const ownedBills = roundMoney(this.ownedExternalBillsByMember.get(member.memberId) ?? ZERO);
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

		return computeSettlementPayments(balances, destinations);
	}

	/**
	 * Build per-payment-method total and member-share breakdowns for methods with positive spend.
	 */
	private buildMethodBreakdowns(): RateioPaymentMethodBreakdown[] {
		const breakdowns: RateioPaymentMethodBreakdown[] = [];

		for (const method of this.paymentMethods) {
			const breakdown = this.methodBreakdownMap.get(method.id)?.toBreakdown(this.memberMap);
			if (breakdown) {
				breakdowns.push(breakdown);
			}
		}

		return breakdowns;
	}
}

/**
 * Per-member stateful accumulator keeping paired totals and per-method maps in sync.
 */
class MemberAccumulator {
	public readonly member: RateioMemberInput;

	private sharedGross = ZERO;
	private inflowCredit = ZERO;
	private personalTotal = ZERO;
	private totalAbates = ZERO;
	private cashInflowsReceived = ZERO;
	private readonly abatesByMethod = new Map<number | null, Decimal>();
	private readonly sharedByMethod = new Map<number | null, Decimal>();
	private readonly externalOwedByMethod = new Map<number | null, Decimal>();

	public constructor(member: RateioMemberInput) {
		this.member = member;
	}

	public recordCashInflowReceived(amount: Decimal): void {
		this.cashInflowsReceived = this.cashInflowsReceived.plus(amount);
	}

	public recordInflowCredit(share: Decimal): void {
		this.inflowCredit = this.inflowCredit.plus(share);
	}

	public recordAbate(paymentMethodId: number | null, amount: Decimal): void {
		this.totalAbates = this.totalAbates.plus(amount);
		addToDecimalMap(this.abatesByMethod, paymentMethodId, amount);
	}

	public recordExternalOwed(paymentMethodId: number | null, share: Decimal): void {
		addToDecimalMap(this.externalOwedByMethod, paymentMethodId, share);
	}

	public recordPersonalShare(share: Decimal): void {
		this.personalTotal = this.personalTotal.plus(share);
	}

	public recordSharedShare(paymentMethodId: number | null, share: Decimal): void {
		this.sharedGross = this.sharedGross.plus(share);
		addToDecimalMap(this.sharedByMethod, paymentMethodId, share);
	}

	public getExternalOwedTotal(): Decimal {
		return roundMoney(sum(this.externalOwedByMethod.values()));
	}

	public buildExternalPayments(
		methodMap: ReadonlyMap<number, RateioPaymentMethodInput>
	): SettlementPayment[] {
		const payments: SettlementPayment[] = [];
		for (const [paymentMethodId, amount] of this.externalOwedByMethod.entries()) {
			if (paymentMethodId === null) {
				continue;
			}
			const rounded = roundMoney(amount);
			if (!rounded.gt(ZERO)) {
				continue;
			}
			payments.push({
				fromMemberId: this.member.id,
				targetKind: 'PAYMENT_METHOD',
				targetLabel: methodMap.get(paymentMethodId)?.name ?? `Meio #${paymentMethodId}`,
				targetPaymentMethodId: paymentMethodId,
				targetMemberId: null,
				amount: rounded
			});
		}
		return payments;
	}

	public toCapInput(): CapMemberInput {
		return {
			memberId: this.member.id,
			sharedBeforeCap: this.getSharedBeforeCap(),
			income: this.member.income,
			incomeCapPercent: this.member.incomeCapPercent,
			redistributionWeight: this.member.defaultWeight
		};
	}

	public toResult(
		cap: CapMemberResult | undefined,
		methodMap: ReadonlyMap<number, RateioPaymentMethodInput>
	): RateioMemberResult {
		const sharedBeforeCap = this.getSharedBeforeCap();
		const sharedAfterCap = cap?.sharedAfterCap ?? sharedBeforeCap;
		const totalResponsibility = roundMoney(sharedAfterCap.plus(this.personalTotal));
		const netBalance = roundMoney(
			totalResponsibility.minus(this.totalAbates).plus(this.cashInflowsReceived)
		);

		return {
			memberId: this.member.id,
			memberName: this.member.name,
			sharedGross: roundMoney(this.sharedGross),
			inflowCredit: roundMoney(this.inflowCredit),
			sharedBeforeCap,
			capLimit: cap?.capLimit ?? null,
			capRelief: cap?.capRelief ?? ZERO,
			capSurcharge: cap?.capSurcharge ?? ZERO,
			sharedAfterCap,
			wasCapped: cap?.wasCapped ?? false,
			personalTotal: roundMoney(this.personalTotal),
			totalResponsibility,
			totalAbates: roundMoney(this.totalAbates),
			cashInflowsReceived: roundMoney(this.cashInflowsReceived),
			netBalance,
			abatesByMethod: toPaymentSummaryList(this.abatesByMethod, methodMap),
			sharedByMethod: toPaymentSummaryList(this.sharedByMethod, methodMap)
		};
	}

	private getSharedBeforeCap(): Decimal {
		return roundMoney(this.sharedGross.minus(this.inflowCredit));
	}
}

/**
 * Per-payment-method accumulator tracking total spend and per-member share allocations.
 */
class MethodAccumulator {
	private readonly method: RateioPaymentMethodInput;
	private totalAmount = ZERO;
	private readonly memberShares = new Map<number, Decimal>();

	public constructor(method: RateioPaymentMethodInput) {
		this.method = method;
	}

	public recordSpend(amount: Decimal): void {
		this.totalAmount = this.totalAmount.plus(amount);
	}

	public recordMemberShare(memberId: number, share: Decimal): void {
		addToDecimalMap(this.memberShares, memberId, share);
	}

	public toBreakdown(
		memberMap: ReadonlyMap<number, MemberAccumulator>
	): RateioPaymentMethodBreakdown | null {
		if (!this.totalAmount.gt(ZERO)) {
			return null;
		}

		const memberShares: Array<{ memberId: number; memberName: string; amount: Decimal }> = [];
		for (const [memberId, share] of this.memberShares.entries()) {
			const rounded = roundMoney(share);
			if (rounded.gt(ZERO)) {
				memberShares.push({
					memberId,
					memberName: memberMap.get(memberId)?.member.name ?? `#${memberId}`,
					amount: rounded
				});
			}
		}

		return {
			paymentMethodId: this.method.id,
			paymentMethodName: this.method.name,
			kind: this.method.kind,
			ownerMemberId: this.method.ownerMemberId,
			totalAmount: roundMoney(this.totalAmount),
			memberShares
		};
	}
}

/**
 * Materialize sorted payment-method summaries from an accumulation map.
 */
function toPaymentSummaryList(
	source: ReadonlyMap<number | null, Decimal>,
	methodMap: ReadonlyMap<number, RateioPaymentMethodInput>
): RateioMemberPaymentSummary[] {
	const rows: RateioMemberPaymentSummary[] = [];
	for (const [paymentMethodId, amount] of source.entries()) {
		const rounded = roundMoney(amount);
		if (!rounded.gt(ZERO)) {
			continue;
		}
		const methodName =
			paymentMethodId === null
				? DIRECT_PAYMENT_LABEL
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
 * Accumulate a Decimal delta into a keyed map.
 */
function addToDecimalMap<K>(map: Map<K, Decimal>, key: K, delta: Decimal): void {
	const current = map.get(key) ?? ZERO;
	map.set(key, current.plus(delta));
}