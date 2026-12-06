/**
 * Tenant-scoped cycle lifecycle, per-cycle member configuration, and workspace loader.
 */
import type Decimal from 'decimal.js';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { evaluateCycleRateio } from '#lib/bills/rateio';
import type {
	BillCycleStatus,
	BillEntryKind,
	BillEntryStatus,
	BillSplitScope,
	PaymentMethodKind,
	RateioEntryInput,
	RateioEvaluationResult,
	RateioMemberInput
} from '#lib/bills/types';
import { formatYearMonth, type YearMonth } from '#lib/bills/year-month';
import { ONE } from '#lib/finance/decimal';
import type { UserDb } from '#lib/server/db';
import {
	billCycleMembers,
	billCycles,
	billEntries,
	billEntryParticipants,
	billInstallmentPlans,
	billMembers
} from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { instantiateRecurringBillsForCycle } from './recurring';
import {
	type BillMemberRow,
	type BillMutationResult,
	listBillMembers,
	listPaymentMethods,
	type PaymentMethodRow
} from './settings';

/**
 * Summary metadata for a monthly rateio cycle.
 */
export interface BillCycleSummary {
	id: number;
	referenceMonth: YearMonth;
	status: BillCycleStatus;
	closedDate: IsoDate | null;
	notes: string | null;
}

/**
 * Per-cycle income, cap percentage, and participation flag for a single member.
 */
export interface CycleMemberRow {
	memberId: number;
	memberName: string;
	defaultWeight: Decimal;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	participates: boolean;
}

/**
 * Input payload for updating a member's cycle-specific income and cap settings.
 */
export interface CycleMemberUpdateInput {
	memberId: number;
	income: Decimal | null;
	incomeCapPercent: Decimal | null;
	participates: boolean;
}

/**
 * Serialized participant assignment on a cycle entry.
 */
export interface BillEntryParticipantRow {
	memberId: number;
	memberName: string;
	weight: Decimal;
}

/**
 * Full ledger entry record for a cycle workspace table and inline editor.
 */
export interface BillEntryRow {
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
	participants: BillEntryParticipantRow[];
}

/**
 * Complete server payload for the `/bills` monthly rateio workspace.
 */
export interface CycleWorkspaceData {
	cycles: BillCycleSummary[];
	activeCycle: BillCycleSummary | null;
	cycleMembers: CycleMemberRow[];
	entries: BillEntryRow[];
	evaluation: RateioEvaluationResult | null;
	allMembers: BillMemberRow[];
	activeMembers: BillMemberRow[];
	paymentMethods: PaymentMethodRow[];
}

export type OpenCycleResult =
	{ ok: true; referenceMonth: YearMonth } | { ok: false; error: string };

/**
 * List all rateio cycles owned by the current user ordered from newest to oldest month.
 */
export function listBillCycles(ctx: UserDb): BillCycleSummary[] {
	return ctx.db
		.select({
			id: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status,
			closedDate: billCycles.closedDate,
			notes: billCycles.notes
		})
		.from(billCycles)
		.where(eq(billCycles.userId, ctx.userId))
		.orderBy(desc(billCycles.referenceMonth))
		.all();
}

/**
 * Open a new monthly rateio cycle, copying default incomes and caps from active family members.
 */
export function openBillCycle(
	ctx: UserDb,
	input: { referenceMonth: YearMonth; notes: string | null }
): OpenCycleResult {
	const activeMembers = listBillMembers(ctx).filter((member) => member.active);
	if (activeMembers.length === 0) {
		return {
			ok: false,
			error: 'Cadastre ao menos um participante ativo antes de abrir um ciclo.'
		};
	}

	const existing = ctx.db
		.select({ id: billCycles.id })
		.from(billCycles)
		.where(
			and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, input.referenceMonth))
		)
		.get();
	if (existing) {
		return {
			ok: false,
			error: `O ciclo ${formatYearMonth(input.referenceMonth)} já existe.`
		};
	}

	ctx.db.transaction((tx) => {
		const [cycle] = tx
			.insert(billCycles)
			.values({
				userId: ctx.userId,
				referenceMonth: input.referenceMonth,
				status: 'OPEN',
				notes: input.notes
			})
			.returning({ id: billCycles.id })
			.all();

		tx.insert(billCycleMembers)
			.values(
				activeMembers.map((member) => ({
					cycleId: cycle.id,
					memberId: member.id,
					income: member.defaultIncome,
					incomeCapPercent: member.incomeCapPercent,
					participates: true
				}))
			)
			.run();
	});

	instantiateRecurringBillsForCycle(ctx, input.referenceMonth);

	return { ok: true, referenceMonth: input.referenceMonth };
}

/**
 * Upsert per-cycle member incomes, caps, and participation flags for an open cycle.
 */
export function saveCycleMembers(
	ctx: UserDb,
	cycleId: number,
	updates: readonly CycleMemberUpdateInput[]
): BillMutationResult {
	const cycle = ctx.db
		.select({ id: billCycles.id, status: billCycles.status })
		.from(billCycles)
		.where(and(eq(billCycles.id, cycleId), eq(billCycles.userId, ctx.userId)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}
	if (cycle.status === 'CLOSED') {
		return { ok: false, error: 'Ciclo fechado não pode ser alterado.' };
	}

	const ownedIds = new Set(
		ctx.db
			.select({ id: billMembers.id })
			.from(billMembers)
			.where(eq(billMembers.userId, ctx.userId))
			.all()
			.map((row) => row.id)
	);
	const seen = new Set<number>();
	for (const update of updates) {
		if (!ownedIds.has(update.memberId)) {
			return { ok: false, error: 'Participante inválido para sua conta.' };
		}
		if (seen.has(update.memberId)) {
			return { ok: false, error: 'Participante duplicado na configuração do ciclo.' };
		}
		seen.add(update.memberId);
	}

	ctx.db.transaction((tx) => {
		for (const update of updates) {
			tx.insert(billCycleMembers)
				.values({
					cycleId,
					memberId: update.memberId,
					income: update.income,
					incomeCapPercent: update.incomeCapPercent,
					participates: update.participates
				})
				.onConflictDoUpdate({
					target: [billCycleMembers.cycleId, billCycleMembers.memberId],
					set: {
						income: update.income,
						incomeCapPercent: update.incomeCapPercent,
						participates: update.participates
					}
				})
				.run();
		}
	});

	return { ok: true };
}

/**
 * Permanently delete a monthly rateio cycle (open or closed), its entries for that month,
 * empty installment plans, and any frozen audit snapshot.
 */
export function deleteBillCycle(ctx: UserDb, cycleId: number): BillMutationResult {
	const cycle = ctx.db
		.select({ id: billCycles.id, referenceMonth: billCycles.referenceMonth })
		.from(billCycles)
		.where(and(eq(billCycles.id, cycleId), eq(billCycles.userId, ctx.userId)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}

	ctx.db.transaction((tx) => {
		const planIds = Array.from(
			new Set(
				tx
					.select({ installmentPlanId: billEntries.installmentPlanId })
					.from(billEntries)
					.where(
						and(
							eq(billEntries.userId, ctx.userId),
							eq(billEntries.referenceMonth, cycle.referenceMonth),
							isNotNull(billEntries.installmentPlanId)
						)
					)
					.all()
					.map((row) => row.installmentPlanId)
					.filter((id): id is number => id !== null)
			)
		);

		tx.delete(billEntries)
			.where(
				and(
					eq(billEntries.userId, ctx.userId),
					eq(billEntries.referenceMonth, cycle.referenceMonth)
				)
			)
			.run();

		for (const planId of planIds) {
			const remaining = tx
				.select({ id: billEntries.id })
				.from(billEntries)
				.where(and(eq(billEntries.userId, ctx.userId), eq(billEntries.installmentPlanId, planId)))
				.get();
			if (!remaining) {
				tx.delete(billInstallmentPlans)
					.where(
						and(eq(billInstallmentPlans.id, planId), eq(billInstallmentPlans.userId, ctx.userId))
					)
					.run();
			}
		}

		tx.delete(billCycles)
			.where(and(eq(billCycles.id, cycle.id), eq(billCycles.userId, ctx.userId)))
			.run();
	});

	return { ok: true };
}

/**
 * Permanently delete a monthly rateio cycle by its `YYYY-MM` reference month.
 */
export function deleteBillCycleByMonth(ctx: UserDb, referenceMonth: YearMonth): BillMutationResult {
	const cycle = ctx.db
		.select({ id: billCycles.id })
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}
	return deleteBillCycle(ctx, cycle.id);
}

/**
 * Load all data and live rateio evaluation required by the `/bills` workspace for a target month.
 */
export function getCycleWorkspace(
	ctx: UserDb,
	requestedMonth: YearMonth | null
): CycleWorkspaceData {
	const allMembers = listBillMembers(ctx);
	const activeMembers = allMembers.filter((member) => member.active);
	const paymentMethods = listPaymentMethods(ctx);
	const cycles = listBillCycles(ctx);

	const activeCycle = selectActiveCycle(cycles, requestedMonth);
	if (!activeCycle) {
		return {
			cycles,
			activeCycle: null,
			cycleMembers: [],
			entries: [],
			evaluation: null,
			allMembers,
			activeMembers,
			paymentMethods
		};
	}

	const memberById = new Map(allMembers.map((member) => [member.id, member]));
	const paymentMethodById = new Map(paymentMethods.map((method) => [method.id, method]));

	const cycleMembers = loadCycleMemberRows(ctx, activeCycle, allMembers, activeMembers, memberById);
	const entries = loadCycleEntries(ctx, activeCycle.referenceMonth, memberById, paymentMethodById);

	const rateioMembers = buildRateioMembers(cycleMembers, entries, memberById);
	const rateioEntries: RateioEntryInput[] = entries.map((entry) => ({
		id: entry.id,
		kind: entry.kind,
		splitScope: entry.splitScope,
		status: entry.status,
		amount: entry.amount,
		paymentMethodId: entry.paymentMethodId,
		paidByMemberId: entry.paidByMemberId,
		participants: entry.participants.map((p) => ({ memberId: p.memberId, weight: p.weight }))
	}));

	const evaluation = evaluateCycleRateio({
		members: rateioMembers,
		paymentMethods,
		entries: rateioEntries
	});

	return {
		cycles,
		activeCycle,
		cycleMembers,
		entries,
		evaluation,
		allMembers,
		activeMembers,
		paymentMethods
	};
}

/**
 * Pick the cycle matching `requestedMonth`, falling back to latest open cycle or newest cycle.
 */
function selectActiveCycle(
	cycles: readonly BillCycleSummary[],
	requestedMonth: YearMonth | null
): BillCycleSummary | null {
	if (cycles.length === 0) {
		return null;
	}
	if (requestedMonth !== null) {
		const exactMatch = cycles.find((cycle) => cycle.referenceMonth === requestedMonth);
		if (exactMatch) {
			return exactMatch;
		}
	}
	return cycles.find((cycle) => cycle.status === 'OPEN') ?? cycles[0];
}

/**
 * Load stored cycle member configs and merge active defaults for newly added members on open cycles.
 */
function loadCycleMemberRows(
	ctx: UserDb,
	cycle: BillCycleSummary,
	allMembers: readonly BillMemberRow[],
	activeMembers: readonly BillMemberRow[],
	memberById: Map<number, BillMemberRow>
): CycleMemberRow[] {
	const savedRows = ctx.db
		.select()
		.from(billCycleMembers)
		.where(eq(billCycleMembers.cycleId, cycle.id))
		.all();

	const rowsByMemberId = new Map<number, CycleMemberRow>();
	for (const saved of savedRows) {
		const member = memberById.get(saved.memberId);
		if (!member) {
			continue;
		}
		rowsByMemberId.set(saved.memberId, {
			memberId: saved.memberId,
			memberName: member.name,
			defaultWeight: member.defaultWeight,
			income: saved.income,
			incomeCapPercent: saved.incomeCapPercent,
			participates: saved.participates
		});
	}

	if (cycle.status === 'OPEN') {
		for (const activeMember of activeMembers) {
			if (!rowsByMemberId.has(activeMember.id)) {
				rowsByMemberId.set(activeMember.id, {
					memberId: activeMember.id,
					memberName: activeMember.name,
					defaultWeight: activeMember.defaultWeight,
					income: activeMember.defaultIncome,
					incomeCapPercent: activeMember.incomeCapPercent,
					participates: true
				});
			}
		}
	}

	const memberOrder = new Map(allMembers.map((member, index) => [member.id, index]));
	return [...rowsByMemberId.values()].sort(
		(a, b) => (memberOrder.get(a.memberId) ?? 0) - (memberOrder.get(b.memberId) ?? 0)
	);
}

/**
 * Load all ledger entries and their weighted participants for a given reference month.
 */
function loadCycleEntries(
	ctx: UserDb,
	referenceMonth: YearMonth,
	memberById: Map<number, BillMemberRow>,
	paymentMethodById: Map<number, PaymentMethodRow>
): BillEntryRow[] {
	const entryRows = ctx.db
		.select()
		.from(billEntries)
		.where(and(eq(billEntries.userId, ctx.userId), eq(billEntries.referenceMonth, referenceMonth)))
		.orderBy(desc(billEntries.date), desc(billEntries.id))
		.all();

	if (entryRows.length === 0) {
		return [];
	}

	const participantRows = ctx.db
		.select()
		.from(billEntryParticipants)
		.where(
			inArray(
				billEntryParticipants.entryId,
				entryRows.map((row) => row.id)
			)
		)
		.all();

	const participantsByEntryId = new Map<number, BillEntryParticipantRow[]>();
	for (const row of participantRows) {
		const list = participantsByEntryId.get(row.entryId) ?? [];
		list.push({
			memberId: row.memberId,
			memberName: memberById.get(row.memberId)?.name ?? `#${row.memberId}`,
			weight: row.weight
		});
		participantsByEntryId.set(row.entryId, list);
	}

	for (const list of participantsByEntryId.values()) {
		list.sort((a, b) => a.memberName.localeCompare(b.memberName, 'pt-BR'));
	}

	return entryRows.map((row) => {
		const method =
			row.paymentMethodId === null ? null : (paymentMethodById.get(row.paymentMethodId) ?? null);
		return {
			id: row.id,
			referenceMonth: row.referenceMonth,
			kind: row.kind,
			splitScope: row.splitScope,
			status: row.status,
			description: row.description,
			date: row.date,
			amount: row.amount,
			paymentMethodId: row.paymentMethodId,
			paymentMethodName: method?.name ?? null,
			paymentMethodKind: method?.kind ?? null,
			paidByMemberId: row.paidByMemberId,
			paidByMemberName: memberById.get(row.paidByMemberId)?.name ?? `#${row.paidByMemberId}`,
			installmentNumber: row.installmentNumber,
			installmentTotal: row.installmentTotal,
			notes: row.notes,
			participants: participantsByEntryId.get(row.id) ?? []
		};
	});
}

/**
 * Build evaluator member inputs, including any historical member referenced by an entry.
 */
function buildRateioMembers(
	cycleMembers: readonly CycleMemberRow[],
	entries: readonly BillEntryRow[],
	memberById: Map<number, BillMemberRow>
): RateioMemberInput[] {
	const result: RateioMemberInput[] = cycleMembers.map((cm) => ({
		id: cm.memberId,
		name: cm.memberName,
		income: cm.income,
		incomeCapPercent: cm.incomeCapPercent,
		defaultWeight: cm.defaultWeight,
		participates: cm.participates
	}));

	const includedIds = new Set(result.map((m) => m.id));

	const ensureMemberIncluded = (memberId: number) => {
		if (includedIds.has(memberId)) {
			return;
		}
		includedIds.add(memberId);
		const member = memberById.get(memberId);
		result.push({
			id: memberId,
			name: member?.name ?? `#${memberId}`,
			income: null,
			incomeCapPercent: null,
			defaultWeight: member?.defaultWeight ?? ONE,
			participates: false
		});
	};

	for (const entry of entries) {
		ensureMemberIncluded(entry.paidByMemberId);
		for (const participant of entry.participants) {
			ensureMemberIncluded(participant.memberId);
		}
	}

	return result;
}
