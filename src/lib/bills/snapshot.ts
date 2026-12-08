/**
 * Pure serialization, deserialization, and plain-text summary formatting for closed rateio snapshots.
 */

import Decimal from 'decimal.js';
import { parse, stringify } from 'devalue';
import { d, formatBRL, ZERO } from '#lib/finance/decimal';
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
	paymentMethodKind: PaymentMethodKind | null;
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

const snapshotReducers = {
	Decimal: (value: unknown): false | string => value instanceof Decimal && value.toFixed()
};

const snapshotRevivers = {
	Decimal: (value: string): Decimal => d(value)
};

/**
 * Serialize a `ClosedCycleSnapshot` with `devalue`, preserving exact `Decimal` instances.
 */
export function serializeCycleSnapshot(snapshot: ClosedCycleSnapshot): string {
	return stringify(snapshot, snapshotReducers);
}

/**
 * Deserialize a stored `devalue` snapshot string back into typed `Decimal` domain objects.
 */
export function deserializeCycleSnapshot(raw: string): ClosedCycleSnapshot {
	const parsed: unknown = parse(raw, snapshotRevivers);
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
 * Generate a pt-BR plain-text summary of a closed rateio cycle for sharing with family members.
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
			`Total compartilhado: ${formatPlainBrl(evaluation.totalSharedGross)}`,
			`Total pessoal: ${formatPlainBrl(evaluation.totalPersonal)}`,
			evaluation.totalInflows.gt(ZERO) &&
				`Reembolsos / créditos: ${formatPlainBrl(evaluation.totalInflows)}`
		],
		['Resumo por membro:', ...evaluation.members.map(formatMemberSummaryLine)],
		[
			'Acerto Final (Simplificado):',
			...(evaluation.payments.length === 0
				? ['- Nenhum acerto pendente.']
				: evaluation.payments.map((payment) => {
						const fromName = memberNameById.get(payment.fromMemberId) ?? `#${payment.fromMemberId}`;
						return `- ${fromName} → ${payment.targetLabel}: ${formatPlainBrl(payment.amount)}`;
					}))
		],
		evaluation.paymentMethods.length > 0 && [
			'Resumo por Meio de Pagamento:',
			...evaluation.paymentMethods.map(
				(method) => `- ${method.paymentMethodName}: ${formatPlainBrl(method.totalAmount)}`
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
		netLabel = `Saldo a pagar: ${formatPlainBrl(member.netBalance)}`;
	} else if (member.netBalance.isNegative()) {
		netLabel = `Saldo a receber: ${formatPlainBrl(member.netBalance.abs())}`;
	}
	return `- ${member.memberName}${capTag}: responsabilidade ${formatPlainBrl(member.totalResponsibility)} | ${netLabel}`;
}

/**
 * Format a `Decimal` as Brazilian Real (`R$ 1.234,56`) with regular spaces for plain-text sharing.
 */
function formatPlainBrl(value: Decimal): string {
	return formatBRL(value).replace(/\u00A0/g, ' ');
}
