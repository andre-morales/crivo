/**
 * Pure serialization, deserialization, and plain-text summary formatting for closed rateio snapshots.
 */

import type Decimal from 'decimal.js';
import { parse, stringify } from 'devalue';
import {
	decimalReducers,
	decimalRevivers,
	formatBRL,
	ZERO
} from '#lib/utils/decimal';
import { type IsoDate, isoToBrDate } from '#lib/utils/date';
import type {
	BillEntryKind,
	BillEntryStatus,
	BillSplitScope,
	PaymentMethodKind,
	RateioEvaluationResult,
	RateioMemberResult
} from './types';
import { formatYearMonth, type YearMonth } from './year-month';

/**
 * Immutable audit snapshot persisted when a monthly rateio cycle is closed.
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

export interface SnapshotCycleMember {
	memberId: number;
	memberName: string;
	defaultWeight: Decimal;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	participates: boolean;
}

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
	paymentMethodKind: PaymentMethodKind | null;
	paidByMemberId: number;
	paidByMemberName: string;
	installmentNumber: number | null;
	installmentTotal: number | null;
	notes: string | null;
	participants: SnapshotEntryParticipant[];
}

export interface SnapshotEntryParticipant {
	memberId: number;
	memberName: string;
	weight: Decimal;
}

export function serializeCycleSnapshot(snapshot: ClosedCycleSnapshot): string {
	return stringify(snapshot, decimalReducers);
}

export function deserializeCycleSnapshot(raw: string): ClosedCycleSnapshot {
	const parsed: unknown = parse(raw, decimalRevivers);
	if (
		typeof parsed !== 'object' ||
		parsed === null ||
		!('version' in parsed) ||
		parsed.version !== 1
	) {
		const version =
			typeof parsed === 'object' && parsed !== null && 'version' in parsed
				? String(parsed.version)
				: 'unknown';
		throw new Error(`Unsupported closed cycle snapshot version: ${version}`);
	}

	return parsed as ClosedCycleSnapshot;
}

/**
 * Generate a pt-BR plain-text summary of a closed rateio cycle.
 */
export function formatCycleSummaryText(snapshot: ClosedCycleSnapshot): string {
	const { evaluation } = snapshot;
	const memberNameById = new Map(
		evaluation.members.map((member) => [member.memberId, member.memberName])
	);

	const sections: Array<Array<string | false | null | undefined> | false> = [
		[
			`Rateio — ${formatYearMonth(snapshot.referenceMonth)} (fechado em ${isoToBrDate(snapshot.closedDate)})`,
			snapshot.notes && `Observações: ${snapshot.notes}`
		],
		[
			`Total compartilhado: ${formatBRL(evaluation.totalSharedGross)}`,
			`Total pessoal: ${formatBRL(evaluation.totalPersonal)}`,
			evaluation.totalInflows.gt(ZERO) &&
				`Reembolsos / créditos: ${formatBRL(evaluation.totalInflows)}`
		],
		['Resumo por membro:', ...evaluation.members.map(formatMemberSummaryLine)],
		[
			'Acerto Final (Simplificado):',
			...(evaluation.payments.length === 0
				? ['- Nenhum acerto pendente.']
				: evaluation.payments.map((payment) => {
						const fromName = memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`;
						return `- ${fromName} → ${payment.targetLabel}: ${formatBRL(payment.amount)}`;
					}))
		],
		evaluation.paymentMethods.length > 0 && [
			'Resumo por Meio de Pagamento:',
			...evaluation.paymentMethods.map(
				(method) => `- ${method.paymentMethodName}: ${formatBRL(method.totalAmount)}`
			)
		]
	];

	return sections
		.filter((section): section is Array<string | false | null | undefined> => Boolean(section))
		.map((lines) => lines.filter((line): line is string => Boolean(line)).join('\n'))
		.join('\n\n');
}

function formatMemberSummaryLine(member: RateioMemberResult): string {
	const capTag = member.wasCapped ? ' [Teto aplicado]' : '';
	let netLabel = 'Quitado';
	if (member.netBalance.gt(ZERO)) {
		netLabel = `Saldo a pagar: ${formatBRL(member.netBalance)}`;
	} else if (member.netBalance.isNegative()) {
		netLabel = `Saldo a receber: ${formatBRL(member.netBalance.abs())}`;
	}
	return `- ${member.memberName}${capTag}: responsabilidade ${formatBRL(member.totalResponsibility)} | ${netLabel}`;
}
