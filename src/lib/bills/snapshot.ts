/**
 * Pure serialization, deserialization, and plain-text summary formatting for closed rateio snapshots.
 */
import type Decimal from 'decimal.js';
import { d, roundMoney, ZERO } from '#lib/finance/decimal';
import { type IsoDate, isoToBrDate, toIsoDate } from '#lib/utils/date';
import type {
	BillEntryKind,
	BillEntryStatus,
	BillSplitScope,
	PaymentMethodKind,
	RateioEvaluationResult,
	RateioMemberPaymentSummary,
	RateioMemberResult,
	RateioPaymentMethodBreakdown,
	SettlementPayment,
	SettlementTargetKind
} from './types';
import { formatYearMonth, toYearMonth, type YearMonth } from './year-month';

/**
 * Frozen cycle member income/cap configuration stored in a closed snapshot.
 */
export interface SnapshotCycleMember {
	memberId: number;
	memberName: string;
	defaultWeight: Decimal;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	participates: boolean;
}

/**
 * Frozen entry participant weight stored in a closed snapshot.
 */
export interface SnapshotEntryParticipant {
	memberId: number;
	memberName: string;
	weight: Decimal;
}

/**
 * Frozen ledger entry stored in a closed snapshot.
 */
export interface SnapshotEntry {
	id: number;
	referenceMonth: YearMonth;
	kind: BillEntryKind;
	splitScope: BillSplitScope;
	status: BillEntryStatus;
	description: string;
	date: IsoDate;
	amount: Decimal;
	paymentMethodId: number | null;
	paymentMethodName: string | null;
	paidByMemberId: number;
	paidByMemberName: string;
	installmentNumber: number | null;
	installmentTotal: number | null;
	notes: string | null;
	participants: SnapshotEntryParticipant[];
}

/**
 * Immutable audit snapshot persisted when a monthly rateio cycle is manually closed.
 */
export interface ClosedCycleSnapshot {
	version: 1;
	referenceMonth: YearMonth;
	closedDate: IsoDate;
	closedAt: string;
	notes: string | null;
	cycleMembers: SnapshotCycleMember[];
	entries: SnapshotEntry[];
	evaluation: RateioEvaluationResult;
}

interface SerializedPaymentSummary {
	paymentMethodId: number | null;
	paymentMethodName: string;
	amount: string;
}

interface SerializedMemberResult {
	memberId: number;
	memberName: string;
	householdBillsShare: string;
	cardSharedShare: string;
	directSharedShare: string;
	sharedGross: string;
	inflowCredit: string;
	sharedBeforeCap: string;
	capLimit: string | null;
	capRelief: string;
	capSurcharge: string;
	sharedAfterCap: string;
	wasCapped: boolean;
	personalTotal: string;
	totalResponsibility: string;
	totalAbates: string;
	cashInflowsReceived: string;
	netBalance: string;
	abatesByMethod: SerializedPaymentSummary[];
	owedByMethod: SerializedPaymentSummary[];
}

interface SerializedMethodBreakdown {
	paymentMethodId: number;
	paymentMethodName: string;
	kind: PaymentMethodKind;
	ownerMemberId: number;
	totalAmount: string;
	memberShares: Array<{ memberId: number; memberName: string; amount: string }>;
}

interface SerializedSettlementPayment {
	fromMemberId: number;
	targetKind: SettlementTargetKind;
	targetLabel: string;
	targetPaymentMethodId: number | null;
	targetMemberId: number | null;
	amount: string;
}

interface SerializedClosedCycleSnapshot {
	version: 1;
	referenceMonth: string;
	closedDate: string;
	closedAt: string;
	notes: string | null;
	cycleMembers: Array<{
		memberId: number;
		memberName: string;
		defaultWeight: string;
		income: string | null;
		incomeCapPercent: string | null;
		participates: boolean;
	}>;
	entries: Array<{
		id: number;
		referenceMonth: string;
		kind: BillEntryKind;
		splitScope: BillSplitScope;
		status: BillEntryStatus;
		description: string;
		date: string;
		amount: string;
		paymentMethodId: number | null;
		paymentMethodName: string | null;
		paidByMemberId: number;
		paidByMemberName: string;
		installmentNumber: number | null;
		installmentTotal: number | null;
		notes: string | null;
		participants: Array<{ memberId: number; memberName: string; weight: string }>;
	}>;
	evaluation: {
		totalSharedGross: string;
		totalInflows: string;
		totalPersonal: string;
		totalExternalBills: string;
		totalAbates: string;
		pendingEntryCount: number;
		unabsorbedExcess: string;
		allMembersCapped: boolean;
		members: SerializedMemberResult[];
		paymentMethods: SerializedMethodBreakdown[];
		payments: SerializedSettlementPayment[];
		detailedPayments: SerializedSettlementPayment[];
	};
}

/**
 * Serialize a `ClosedCycleSnapshot` to JSON, preserving exact `Decimal` strings.
 */
export function serializeCycleSnapshot(snapshot: ClosedCycleSnapshot): string {
	const payload: SerializedClosedCycleSnapshot = {
		version: 1,
		referenceMonth: snapshot.referenceMonth,
		closedDate: snapshot.closedDate,
		closedAt: snapshot.closedAt,
		notes: snapshot.notes,
		cycleMembers: snapshot.cycleMembers.map((member) => ({
			memberId: member.memberId,
			memberName: member.memberName,
			defaultWeight: member.defaultWeight.toString(),
			income: member.income === null ? null : member.income.toString(),
			incomeCapPercent:
				member.incomeCapPercent === null ? null : member.incomeCapPercent.toString(),
			participates: member.participates
		})),
		entries: snapshot.entries.map((entry) => ({
			id: entry.id,
			referenceMonth: entry.referenceMonth,
			kind: entry.kind,
			splitScope: entry.splitScope,
			status: entry.status,
			description: entry.description,
			date: entry.date,
			amount: entry.amount.toString(),
			paymentMethodId: entry.paymentMethodId,
			paymentMethodName: entry.paymentMethodName,
			paidByMemberId: entry.paidByMemberId,
			paidByMemberName: entry.paidByMemberName,
			installmentNumber: entry.installmentNumber,
			installmentTotal: entry.installmentTotal,
			notes: entry.notes,
			participants: entry.participants.map((p) => ({
				memberId: p.memberId,
				memberName: p.memberName,
				weight: p.weight.toString()
			}))
		})),
		evaluation: {
			totalSharedGross: snapshot.evaluation.totalSharedGross.toString(),
			totalInflows: snapshot.evaluation.totalInflows.toString(),
			totalPersonal: snapshot.evaluation.totalPersonal.toString(),
			totalExternalBills: snapshot.evaluation.totalExternalBills.toString(),
			totalAbates: snapshot.evaluation.totalAbates.toString(),
			pendingEntryCount: snapshot.evaluation.pendingEntryCount,
			unabsorbedExcess: snapshot.evaluation.unabsorbedExcess.toString(),
			allMembersCapped: snapshot.evaluation.allMembersCapped,
			members: snapshot.evaluation.members.map(serializeMemberResult),
			paymentMethods: snapshot.evaluation.paymentMethods.map(serializeMethodBreakdown),
			payments: snapshot.evaluation.payments.map(serializeSettlementPayment),
			detailedPayments: snapshot.evaluation.detailedPayments.map(serializeSettlementPayment)
		}
	};

	return JSON.stringify(payload);
}

/**
 * Deserialize a stored JSON snapshot string back into typed `Decimal` domain objects.
 */
export function deserializeCycleSnapshot(rawJson: string): ClosedCycleSnapshot {
	const parsed = JSON.parse(rawJson) as Omit<SerializedClosedCycleSnapshot, 'version'> & {
		version: number;
	};
	if (parsed.version !== 1) {
		throw new Error(`Unsupported closed cycle snapshot version: ${String(parsed.version)}`);
	}

	return {
		version: 1,
		referenceMonth: toYearMonth(parsed.referenceMonth),
		closedDate: toIsoDate(parsed.closedDate),
		closedAt: parsed.closedAt,
		notes: parsed.notes,
		cycleMembers: parsed.cycleMembers.map((member) => ({
			memberId: member.memberId,
			memberName: member.memberName,
			defaultWeight: d(member.defaultWeight),
			income: member.income === null ? null : d(member.income),
			incomeCapPercent: member.incomeCapPercent === null ? null : d(member.incomeCapPercent),
			participates: member.participates
		})),
		entries: parsed.entries.map((entry) => ({
			id: entry.id,
			referenceMonth: toYearMonth(entry.referenceMonth),
			kind: entry.kind,
			splitScope: entry.splitScope,
			status: entry.status,
			description: entry.description,
			date: toIsoDate(entry.date),
			amount: d(entry.amount),
			paymentMethodId: entry.paymentMethodId,
			paymentMethodName: entry.paymentMethodName,
			paidByMemberId: entry.paidByMemberId,
			paidByMemberName: entry.paidByMemberName,
			installmentNumber: entry.installmentNumber,
			installmentTotal: entry.installmentTotal,
			notes: entry.notes,
			participants: entry.participants.map((p) => ({
				memberId: p.memberId,
				memberName: p.memberName,
				weight: d(p.weight)
			}))
		})),
		evaluation: {
			totalSharedGross: d(parsed.evaluation.totalSharedGross),
			totalInflows: d(parsed.evaluation.totalInflows),
			totalPersonal: d(parsed.evaluation.totalPersonal),
			totalExternalBills: d(parsed.evaluation.totalExternalBills),
			totalAbates: d(parsed.evaluation.totalAbates),
			pendingEntryCount: parsed.evaluation.pendingEntryCount,
			unabsorbedExcess: d(parsed.evaluation.unabsorbedExcess),
			allMembersCapped: parsed.evaluation.allMembersCapped,
			members: parsed.evaluation.members.map(deserializeMemberResult),
			paymentMethods: parsed.evaluation.paymentMethods.map(deserializeMethodBreakdown),
			payments: parsed.evaluation.payments.map(deserializeSettlementPayment),
			detailedPayments: parsed.evaluation.detailedPayments.map(deserializeSettlementPayment)
		}
	};
}

/**
 * Generate a pt-BR plain-text summary of a closed rateio cycle for sharing with family members.
 */
export function formatCycleSummaryText(snapshot: ClosedCycleSnapshot): string {
	const lines: string[] = [
		`Rateio — ${formatYearMonth(snapshot.referenceMonth)} (fechado em ${isoToBrDate(snapshot.closedDate)})`
	];

	if (snapshot.notes) {
		lines.push(`Observações: ${snapshot.notes}`);
	}

	lines.push('');
	lines.push(`Total compartilhado: ${formatBrl(snapshot.evaluation.totalSharedGross)}`);
	lines.push(`Total pessoal: ${formatBrl(snapshot.evaluation.totalPersonal)}`);
	if (snapshot.evaluation.totalInflows.gt(ZERO)) {
		lines.push(`Reembolsos / créditos: ${formatBrl(snapshot.evaluation.totalInflows)}`);
	}

	lines.push('');
	lines.push('Resumo por membro:');
	const memberNameById = new Map<number, string>();
	for (const member of snapshot.evaluation.members) {
		memberNameById.set(member.memberId, member.memberName);
		const capTag = member.wasCapped ? ' [Teto aplicado]' : '';
		let netLabel = 'Quitado';
		if (member.netBalance.gt(ZERO)) {
			netLabel = `Saldo a pagar: ${formatBrl(member.netBalance)}`;
		} else if (member.netBalance.isNegative()) {
			netLabel = `Saldo a receber: ${formatBrl(member.netBalance.abs())}`;
		}
		lines.push(
			`- ${member.memberName}${capTag}: responsabilidade ${formatBrl(member.totalResponsibility)} | ${netLabel}`
		);
	}

	lines.push('');
	lines.push('Acerto Final (Simplificado):');
	if (snapshot.evaluation.payments.length === 0) {
		lines.push('- Nenhum acerto pendente.');
	} else {
		for (const payment of snapshot.evaluation.payments) {
			const fromName = memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`;
			lines.push(`- ${fromName} → ${payment.targetLabel}: ${formatBrl(payment.amount)}`);
		}
	}

	if (snapshot.evaluation.paymentMethods.length > 0) {
		lines.push('');
		lines.push('Resumo por Meio de Pagamento:');
		for (const method of snapshot.evaluation.paymentMethods) {
			lines.push(`- ${method.paymentMethodName}: ${formatBrl(method.totalAmount)}`);
		}
	}

	return lines.join('\n');
}

/**
 * Format a `Decimal` as Brazilian Real (`R$ 1.234,56`) without relying on UI components.
 */
function formatBrl(value: Decimal): string {
	const rounded = roundMoney(value);
	const isNeg = rounded.isNegative();
	const [intPart, decPart] = rounded.abs().toFixed(2).split('.');
	const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
	return `${isNeg ? '-' : ''}R$ ${grouped},${decPart}`;
}

function serializePaymentSummary(item: RateioMemberPaymentSummary): SerializedPaymentSummary {
	return {
		paymentMethodId: item.paymentMethodId,
		paymentMethodName: item.paymentMethodName,
		amount: item.amount.toString()
	};
}

function deserializePaymentSummary(item: SerializedPaymentSummary): RateioMemberPaymentSummary {
	return {
		paymentMethodId: item.paymentMethodId,
		paymentMethodName: item.paymentMethodName,
		amount: d(item.amount)
	};
}

function serializeMemberResult(member: RateioMemberResult): SerializedMemberResult {
	return {
		memberId: member.memberId,
		memberName: member.memberName,
		householdBillsShare: member.householdBillsShare.toString(),
		cardSharedShare: member.cardSharedShare.toString(),
		directSharedShare: member.directSharedShare.toString(),
		sharedGross: member.sharedGross.toString(),
		inflowCredit: member.inflowCredit.toString(),
		sharedBeforeCap: member.sharedBeforeCap.toString(),
		capLimit: member.capLimit === null ? null : member.capLimit.toString(),
		capRelief: member.capRelief.toString(),
		capSurcharge: member.capSurcharge.toString(),
		sharedAfterCap: member.sharedAfterCap.toString(),
		wasCapped: member.wasCapped,
		personalTotal: member.personalTotal.toString(),
		totalResponsibility: member.totalResponsibility.toString(),
		totalAbates: member.totalAbates.toString(),
		cashInflowsReceived: member.cashInflowsReceived.toString(),
		netBalance: member.netBalance.toString(),
		abatesByMethod: member.abatesByMethod.map(serializePaymentSummary),
		owedByMethod: member.owedByMethod.map(serializePaymentSummary)
	};
}

function deserializeMemberResult(member: SerializedMemberResult): RateioMemberResult {
	return {
		memberId: member.memberId,
		memberName: member.memberName,
		householdBillsShare: d(member.householdBillsShare),
		cardSharedShare: d(member.cardSharedShare),
		directSharedShare: d(member.directSharedShare),
		sharedGross: d(member.sharedGross),
		inflowCredit: d(member.inflowCredit),
		sharedBeforeCap: d(member.sharedBeforeCap),
		capLimit: member.capLimit === null ? null : d(member.capLimit),
		capRelief: d(member.capRelief),
		capSurcharge: d(member.capSurcharge),
		sharedAfterCap: d(member.sharedAfterCap),
		wasCapped: member.wasCapped,
		personalTotal: d(member.personalTotal),
		totalResponsibility: d(member.totalResponsibility),
		totalAbates: d(member.totalAbates),
		cashInflowsReceived: d(member.cashInflowsReceived),
		netBalance: d(member.netBalance),
		abatesByMethod: member.abatesByMethod.map(deserializePaymentSummary),
		owedByMethod: member.owedByMethod.map(deserializePaymentSummary)
	};
}

function serializeMethodBreakdown(method: RateioPaymentMethodBreakdown): SerializedMethodBreakdown {
	return {
		paymentMethodId: method.paymentMethodId,
		paymentMethodName: method.paymentMethodName,
		kind: method.kind,
		ownerMemberId: method.ownerMemberId,
		totalAmount: method.totalAmount.toString(),
		memberShares: method.memberShares.map((share) => ({
			memberId: share.memberId,
			memberName: share.memberName,
			amount: share.amount.toString()
		}))
	};
}

function deserializeMethodBreakdown(
	method: SerializedMethodBreakdown
): RateioPaymentMethodBreakdown {
	return {
		paymentMethodId: method.paymentMethodId,
		paymentMethodName: method.paymentMethodName,
		kind: method.kind,
		ownerMemberId: method.ownerMemberId,
		totalAmount: d(method.totalAmount),
		memberShares: method.memberShares.map((share) => ({
			memberId: share.memberId,
			memberName: share.memberName,
			amount: d(share.amount)
		}))
	};
}

function serializeSettlementPayment(payment: SettlementPayment): SerializedSettlementPayment {
	return {
		fromMemberId: payment.fromMemberId,
		targetKind: payment.targetKind,
		targetLabel: payment.targetLabel,
		targetPaymentMethodId: payment.targetPaymentMethodId,
		targetMemberId: payment.targetMemberId,
		amount: payment.amount.toString()
	};
}

function deserializeSettlementPayment(payment: SerializedSettlementPayment): SettlementPayment {
	return {
		fromMemberId: payment.fromMemberId,
		targetKind: payment.targetKind,
		targetLabel: payment.targetLabel,
		targetPaymentMethodId: payment.targetPaymentMethodId,
		targetMemberId: payment.targetMemberId,
		amount: d(payment.amount)
	};
}
