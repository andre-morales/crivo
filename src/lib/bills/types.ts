import type Decimal from 'decimal.js';
import type { YearMonth } from './year-month';

export const PAYMENT_METHOD_KINDS = ['CREDIT_CARD', 'BENEFIT_CARD', 'BANK_ACCOUNT'] as const;

export type PaymentMethodKind = (typeof PAYMENT_METHOD_KINDS)[number];

export const BILL_ENTRY_KINDS = [
	'HOUSEHOLD_BILL',
	'CARD_EXPENSE',
	'DIRECT_EXPENSE',
	'CASH_INFLOW'
] as const;

export type BillEntryKind = (typeof BILL_ENTRY_KINDS)[number];

export const ALLOWED_PAYMENT_METHOD_KINDS: Readonly<
	Record<BillEntryKind, readonly PaymentMethodKind[]>
> = {
	CARD_EXPENSE: ['CREDIT_CARD'],
	HOUSEHOLD_BILL: ['BANK_ACCOUNT', 'CREDIT_CARD'],
	DIRECT_EXPENSE: ['BENEFIT_CARD', 'BANK_ACCOUNT'],
	CASH_INFLOW: []
};

export const BILL_SPLIT_SCOPES = ['SHARED', 'PERSONAL'] as const;

export type BillSplitScope = (typeof BILL_SPLIT_SCOPES)[number];

export const BILL_ENTRY_STATUSES = ['CONFIRMED', 'PENDING'] as const;

export type BillEntryStatus = (typeof BILL_ENTRY_STATUSES)[number];

export const BILL_CYCLE_STATUSES = ['OPEN', 'CLOSED'] as const;

export type BillCycleStatus = (typeof BILL_CYCLE_STATUSES)[number];

export const RECURRING_AMOUNT_MODES = ['FIXED', 'VARIABLE'] as const;

export type RecurringAmountMode = (typeof RECURRING_AMOUNT_MODES)[number];

/**
 * Participant weight assignment for splitting an expense or cash inflow.
 */
export interface WeightedParticipant {
	memberId: number;
	weight: Decimal;
}

/**
 * Per-member input to the iterative protective income cap algorithm.
 */
export interface CapMemberInput {
	memberId: number;
	sharedBeforeCap: Decimal;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	redistributionWeight: Decimal;
}

/**
 * Per-member output produced by the iterative protective income cap algorithm.
 */
export interface CapMemberResult {
	memberId: number;
	sharedBeforeCap: Decimal;
	capLimit: Decimal | null;
	capRelief: Decimal;
	capSurcharge: Decimal;
	sharedAfterCap: Decimal;
	wasCapped: boolean;
}

/**
 * Full output of the iterative protective income cap calculation.
 */
export interface CapEvaluationResult {
	members: CapMemberResult[];
	unabsorbedExcess: Decimal;
	allMembersCapped: boolean;
}

export type SettlementTargetKind = 'PAYMENT_METHOD' | 'UNLINKED_BILLS' | 'MEMBER_REIMBURSEMENT';

/**
 * Net cycle balance for a single member prior to settlement payment matching.
 */
export interface SettlementMemberBalance {
	memberId: number;
	netBalance: Decimal;
}

/**
 * Destination that requires funding at settlement (an external card/bill or a member reimbursement).
 */
export interface SettlementDestination {
	kind: SettlementTargetKind;
	label: string;
	paymentMethodId: number | null;
	targetMemberId: number | null;
	ownerMemberId: number | null;
	amount: Decimal;
}

/**
 * Concrete payment instruction from a member to an external bill/card or to reimburse another member.
 */
export interface SettlementPayment {
	fromMemberId: number;
	targetKind: SettlementTargetKind;
	targetLabel: string;
	targetPaymentMethodId: number | null;
	targetMemberId: number | null;
	amount: Decimal;
}

/**
 * Single monthly slice generated for an installment purchase plan.
 */
export interface InstallmentSlice {
	installmentNumber: number;
	installmentTotal: number;
	referenceMonth: YearMonth;
	amount: Decimal;
}

/**
 * Member configuration and cycle-specific income/cap inputs for cycle evaluation.
 */
export interface RateioMemberInput {
	id: number;
	name: string;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	defaultWeight: Decimal;
	participates: boolean;
}

/**
 * Payment method metadata used to group fronted/owed totals by source.
 */
export interface RateioPaymentMethodInput {
	id: number;
	name: string;
	kind: PaymentMethodKind;
	ownerMemberId: number;
}

/**
 * Single monthly ledger entry evaluated during cycle rateio computation.
 */
export interface RateioEntryInput {
	id: number;
	kind: BillEntryKind;
	splitScope: BillSplitScope;
	status: BillEntryStatus;
	amount: Decimal;
	paymentMethodId: number | null;
	paidByMemberId: number;
	participants: readonly WeightedParticipant[];
}

/**
 * Amount fronted or owed by a member grouped under a single payment method.
 */
export interface RateioMemberPaymentSummary {
	paymentMethodId: number | null;
	paymentMethodName: string;
	amount: Decimal;
}

/**
 * Complete per-member breakdown produced by evaluating a monthly rateio cycle.
 */
export interface RateioMemberResult {
	memberId: number;
	memberName: string;
	householdBillsShare: Decimal;
	cardSharedShare: Decimal;
	directSharedShare: Decimal;
	sharedGross: Decimal;
	inflowCredit: Decimal;
	sharedBeforeCap: Decimal;
	capLimit: Decimal | null;
	capRelief: Decimal;
	capSurcharge: Decimal;
	sharedAfterCap: Decimal;
	wasCapped: boolean;
	personalTotal: Decimal;
	totalResponsibility: Decimal;
	totalAbates: Decimal;
	cashInflowsReceived: Decimal;
	netBalance: Decimal;
	abatesByMethod: RateioMemberPaymentSummary[];
	owedByMethod: RateioMemberPaymentSummary[];
}

/**
 * Per-payment-method total and member responsibility breakdown for a cycle.
 */
export interface RateioPaymentMethodBreakdown {
	paymentMethodId: number;
	paymentMethodName: string;
	kind: PaymentMethodKind;
	ownerMemberId: number;
	totalAmount: Decimal;
	memberShares: Array<{ memberId: number; memberName: string; amount: Decimal }>;
}

/**
 * End-to-end rateio calculation result for a monthly cycle.
 */
export interface RateioEvaluationResult {
	totalSharedGross: Decimal;
	totalInflows: Decimal;
	totalPersonal: Decimal;
	totalExternalBills: Decimal;
	totalAbates: Decimal;
	pendingEntryCount: number;
	unabsorbedExcess: Decimal;
	allMembersCapped: boolean;
	members: RateioMemberResult[];
	paymentMethods: RateioPaymentMethodBreakdown[];
	payments: SettlementPayment[];
	detailedPayments: SettlementPayment[];
}
