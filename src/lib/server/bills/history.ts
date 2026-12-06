/**
 * Tenant-scoped manual cycle closing, immutable snapshot persistence, and history queries.
 */
import type Decimal from 'decimal.js';
import { and, desc, eq } from 'drizzle-orm';
import {
	type ClosedCycleSnapshot,
	deserializeCycleSnapshot,
	serializeCycleSnapshot
} from '#lib/bills/snapshot';
import type { BillCycleStatus } from '#lib/bills/types';
import type { YearMonth } from '#lib/bills/year-month';
import { ZERO } from '#lib/finance/decimal';
import type { UserDb } from '#lib/server/db';
import { billCycles, billCycleSnapshots } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { getCycleWorkspace } from './cycles';

/**
 * Input payload for manually closing an open monthly rateio cycle.
 */
export interface CloseCycleInput {
	cycleId: number;
	closedDate: IsoDate;
	notes: string | null;
}

/**
 * Result of closing a monthly rateio cycle.
 */
export type CloseCycleResult =
	{ ok: true; referenceMonth: YearMonth } | { ok: false; error: string };

/**
 * Summary item listed on `/bills` for each open or closed monthly cycle.
 */
export interface BillCycleOverviewItem {
	cycleId: number;
	referenceMonth: YearMonth;
	status: BillCycleStatus;
	closedDate: IsoDate | null;
	notes: string | null;
	entryCount: number;
	pendingEntryCount: number;
	totalSharedGross: Decimal;
	totalPersonal: Decimal;
	cappedMemberNames: string[];
}

/**
 * Validate and close an open monthly cycle, writing an immutable JSON audit snapshot.
 */
export function closeBillCycle(ctx: UserDb, input: CloseCycleInput): CloseCycleResult {
	const cycle = ctx.db
		.select({
			id: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status
		})
		.from(billCycles)
		.where(and(eq(billCycles.id, input.cycleId), eq(billCycles.userId, ctx.userId)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}
	if (cycle.status === 'CLOSED') {
		return { ok: false, error: 'Este ciclo já foi fechado.' };
	}

	const workspace = getCycleWorkspace(ctx, cycle.referenceMonth);
	if (!workspace.evaluation) {
		return { ok: false, error: 'Não foi possível calcular o rateio deste ciclo.' };
	}

	if (workspace.evaluation.pendingEntryCount > 0) {
		return {
			ok: false,
			error: `Ainda há ${workspace.evaluation.pendingEntryCount} lançamentos pendentes. Confirme ou remova antes de fechar o ciclo.`
		};
	}

	const closedAt = new Date().toISOString();
	const snapshot: ClosedCycleSnapshot = {
		version: 1,
		referenceMonth: cycle.referenceMonth,
		closedDate: input.closedDate,
		closedAt,
		notes: input.notes,
		cycleMembers: workspace.cycleMembers.map((member) => ({
			memberId: member.memberId,
			memberName: member.memberName,
			defaultWeight: member.defaultWeight,
			income: member.income,
			incomeCapPercent: member.incomeCapPercent,
			participates: member.participates
		})),
		entries: workspace.entries.map((entry) => ({
			id: entry.id,
			referenceMonth: entry.referenceMonth,
			kind: entry.kind,
			splitScope: entry.splitScope,
			status: entry.status,
			description: entry.description,
			date: entry.date,
			amount: entry.amount,
			paymentMethodId: entry.paymentMethodId,
			paymentMethodName: entry.paymentMethodName,
			paymentMethodKind: entry.paymentMethodKind,
			paidByMemberId: entry.paidByMemberId,
			paidByMemberName: entry.paidByMemberName,
			installmentNumber: entry.installmentNumber,
			installmentTotal: entry.installmentTotal,
			notes: entry.notes,
			participants: entry.participants.map((p) => ({
				memberId: p.memberId,
				memberName: p.memberName,
				weight: p.weight
			}))
		})),
		evaluation: workspace.evaluation
	};

	const snapshotJson = serializeCycleSnapshot(snapshot);

	ctx.db.transaction((tx) => {
		tx.update(billCycles)
			.set({
				status: 'CLOSED',
				closedDate: input.closedDate,
				closedAt,
				notes: input.notes
			})
			.where(and(eq(billCycles.id, cycle.id), eq(billCycles.userId, ctx.userId)))
			.run();

		tx.insert(billCycleSnapshots)
			.values({
				cycleId: cycle.id,
				snapshotJson
			})
			.run();
	});

	return { ok: true, referenceMonth: cycle.referenceMonth };
}

/**
 * List all rateio cycles (open and closed) for the current user ordered from newest to oldest month.
 */
export function listBillCycleOverviews(ctx: UserDb): BillCycleOverviewItem[] {
	const rows = ctx.db
		.select({
			cycleId: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status,
			closedDate: billCycles.closedDate,
			notes: billCycles.notes,
			snapshotJson: billCycleSnapshots.snapshotJson
		})
		.from(billCycles)
		.leftJoin(billCycleSnapshots, eq(billCycleSnapshots.cycleId, billCycles.id))
		.where(eq(billCycles.userId, ctx.userId))
		.orderBy(desc(billCycles.referenceMonth))
		.all();

	return rows.map((row) => {
		if (row.status === 'CLOSED' && row.snapshotJson) {
			const snapshot = deserializeCycleSnapshot(row.snapshotJson);
			return {
				cycleId: row.cycleId,
				referenceMonth: row.referenceMonth,
				status: row.status,
				closedDate: row.closedDate,
				notes: row.notes,
				entryCount: snapshot.entries.length,
				pendingEntryCount: 0,
				totalSharedGross: snapshot.evaluation.totalSharedGross,
				totalPersonal: snapshot.evaluation.totalPersonal,
				cappedMemberNames: snapshot.evaluation.members
					.filter((member) => member.wasCapped)
					.map((member) => member.memberName)
			};
		}

		const workspace = getCycleWorkspace(ctx, row.referenceMonth);
		const evaluation = workspace.evaluation;
		return {
			cycleId: row.cycleId,
			referenceMonth: row.referenceMonth,
			status: row.status,
			closedDate: row.closedDate,
			notes: row.notes,
			entryCount: workspace.entries.length,
			pendingEntryCount: evaluation?.pendingEntryCount ?? 0,
			totalSharedGross: evaluation?.totalSharedGross ?? ZERO,
			totalPersonal: evaluation?.totalPersonal ?? ZERO,
			cappedMemberNames: evaluation
				? evaluation.members.filter((member) => member.wasCapped).map((member) => member.memberName)
				: []
		};
	});
}

/**
 * Load the immutable audit snapshot for a single closed monthly cycle.
 */
export function getClosedCycleAudit(
	ctx: UserDb,
	referenceMonth: YearMonth
): ClosedCycleSnapshot | null {
	const row = ctx.db
		.select({
			snapshotJson: billCycleSnapshots.snapshotJson
		})
		.from(billCycles)
		.innerJoin(billCycleSnapshots, eq(billCycleSnapshots.cycleId, billCycles.id))
		.where(
			and(
				eq(billCycles.userId, ctx.userId),
				eq(billCycles.referenceMonth, referenceMonth),
				eq(billCycles.status, 'CLOSED')
			)
		)
		.get();

	if (!row) {
		return null;
	}

	return deserializeCycleSnapshot(row.snapshotJson);
}
