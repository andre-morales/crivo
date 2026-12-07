/**
 * Tenant-scoped installment plan materialization, overview queries, and future-slice cancellation.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { generateInstallmentSchedule } from '#lib/bills/installments';
import type {
	BillCycleStatus,
	BillEntryStatus,
	BillSplitScope,
	PaymentMethodKind,
	WeightedParticipant
} from '#lib/bills/types';
import { formatYearMonth, type YearMonth } from '#lib/bills/year-month';
import { ONE, ZERO } from '#lib/finance/decimal';
import type { UserDb } from '#lib/server/db';
import {
	billCycles,
	billEntries,
	billEntryParticipants,
	billInstallmentPlanParticipants,
	billInstallmentPlans,
	billMembers,
	billPaymentMethods
} from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import type { BillMutationResult } from './settings';

/**
 * Validated input payload for creating an installment purchase across future monthly cycles.
 */
export interface CreateInstallmentPlanInput {
	description: string;
	totalAmount: Decimal;
	installmentCount: number;
	purchaseDate: IsoDate;
	firstReferenceMonth: YearMonth;
	splitScope: BillSplitScope;
	paymentMethodId: number | null;
	paidByMemberId: number;
	participants: readonly WeightedParticipant[];
	notes: string | null;
}

/**
 * Single monthly installment slice materialized under a parent installment plan.
 */
export interface InstallmentPlanSlice {
	entryId: number | null;
	referenceMonth: YearMonth;
	installmentNumber: number;
	installmentTotal: number;
	amount: Decimal;
	status: BillEntryStatus | null;
	isClosedCycle: boolean;
	hasCycle: boolean;
}

/**
 * Aggregated summary and slice breakdown for a single installment plan.
 */
export interface InstallmentPlanSummary {
	id: number;
	description: string;
	totalAmount: Decimal;
	installmentCount: number;
	purchaseDate: IsoDate;
	firstReferenceMonth: YearMonth;
	paymentMethodId: number | null;
	paymentMethodName: string | null;
	paymentMethodKind: PaymentMethodKind | null;
	paidByMemberId: number;
	paidByMemberName: string;
	notes: string | null;
	slices: InstallmentPlanSlice[];
	closedSlicesCount: number;
	openSlicesCount: number;
	remainingAmount: Decimal;
}

/**
 * Aggregated open installment commitment for a single future or open reference month.
 */
export interface MonthlyInstallmentCommitment {
	referenceMonth: YearMonth;
	totalAmount: Decimal;
	sliceCount: number;
	isClosed: boolean;
	hasCycle: boolean;
}

/**
 * Full overview payload for `/bills/installments`.
 */
export interface InstallmentPlansOverview {
	plans: InstallmentPlanSummary[];
	monthlyCommitments: MonthlyInstallmentCommitment[];
	totalRemainingAmount: Decimal;
	activePlansCount: number;
}

/**
 * Result of instantiating missing active installment slices into a cycle.
 */
export type SyncInstallmentsResult =
	{ ok: true; createdCount: number } | { ok: false; error: string };

/**
 * Materialize an installment plan and all of its monthly card entries in a single transaction.
 */
export function createInstallmentPlan(
	ctx: UserDb,
	input: CreateInstallmentPlanInput
): BillMutationResult {
	if (
		!Number.isInteger(input.installmentCount) ||
		input.installmentCount < 2 ||
		input.installmentCount > 60
	) {
		return { ok: false, error: 'A quantidade de parcelas deve ser entre 2 e 60.' };
	}
	if (!input.totalAmount.gt(ZERO)) {
		return { ok: false, error: 'O valor total da compra parcelada deve ser maior que zero.' };
	}
	if (input.participants.length === 0) {
		return { ok: false, error: 'Selecione ao menos um participante para o parcelamento.' };
	}

	const ownedMemberIds = new Set(
		ctx.db
			.select({ id: billMembers.id })
			.from(billMembers)
			.where(eq(billMembers.userId, ctx.userId))
			.all()
			.map((row) => row.id)
	);

	const seenParticipants = new Set<number>();
	for (const participant of input.participants) {
		if (!ownedMemberIds.has(participant.memberId)) {
			return { ok: false, error: 'Participante inválido ou não pertence à sua conta.' };
		}
		if (seenParticipants.has(participant.memberId)) {
			return { ok: false, error: 'Participante duplicado no lançamento.' };
		}
		if (!participant.weight.gt(ZERO)) {
			return { ok: false, error: 'O peso de cada participante deve ser maior que zero.' };
		}
		seenParticipants.add(participant.memberId);
	}

	let effectivePaymentMethodId: number | null = null;
	let effectivePaidByMemberId = input.paidByMemberId;

	if (input.paymentMethodId !== null) {
		const method = ctx.db
			.select({
				id: billPaymentMethods.id,
				ownerMemberId: billPaymentMethods.ownerMemberId
			})
			.from(billPaymentMethods)
			.where(
				and(
					eq(billPaymentMethods.id, input.paymentMethodId),
					eq(billPaymentMethods.userId, ctx.userId)
				)
			)
			.get();
		if (!method) {
			return { ok: false, error: 'Meio de pagamento inválido ou não pertence à sua conta.' };
		}
		effectivePaymentMethodId = method.id;
		effectivePaidByMemberId = method.ownerMemberId;
	} else if (!ownedMemberIds.has(input.paidByMemberId)) {
		return { ok: false, error: 'Pagador inválido ou não pertence à sua conta.' };
	}

	const slices = generateInstallmentSchedule(
		input.totalAmount,
		input.installmentCount,
		input.firstReferenceMonth
	);
	const targetMonths = slices.map((slice) => slice.referenceMonth);
	const existingCycles = ctx.db
		.select({ referenceMonth: billCycles.referenceMonth, status: billCycles.status })
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), inArray(billCycles.referenceMonth, targetMonths)))
		.all();
	const closedCycle = existingCycles.find((cycle) => cycle.status === 'CLOSED');
	if (closedCycle) {
		return {
			ok: false,
			error: `O ciclo ${formatYearMonth(closedCycle.referenceMonth)} já está fechado.`
		};
	}
	const openMonths = new Set(
		existingCycles.filter((cycle) => cycle.status === 'OPEN').map((cycle) => cycle.referenceMonth)
	);

	ctx.db.transaction((tx) => {
		const [plan] = tx
			.insert(billInstallmentPlans)
			.values({
				userId: ctx.userId,
				description: input.description,
				totalAmount: input.totalAmount,
				installmentCount: input.installmentCount,
				purchaseDate: input.purchaseDate,
				firstReferenceMonth: input.firstReferenceMonth,
				paymentMethodId: effectivePaymentMethodId,
				paidByMemberId: effectivePaidByMemberId,
				splitScope: input.splitScope,
				active: true,
				notes: input.notes
			})
			.returning({ id: billInstallmentPlans.id })
			.all();

		tx.insert(billInstallmentPlanParticipants)
			.values(
				input.participants.map((participant) => ({
					planId: plan.id,
					memberId: participant.memberId,
					weight: participant.weight
				}))
			)
			.run();

		for (const slice of slices) {
			if (!openMonths.has(slice.referenceMonth)) {
				continue;
			}
			const [entry] = tx
				.insert(billEntries)
				.values({
					userId: ctx.userId,
					referenceMonth: slice.referenceMonth,
					kind: 'EXPENSE',
					splitScope: input.splitScope,
					status: 'CONFIRMED',
					description: input.description,
					date: input.purchaseDate,
					amount: slice.amount,
					paymentMethodId: effectivePaymentMethodId,
					paidByMemberId: effectivePaidByMemberId,
					installmentPlanId: plan.id,
					installmentNumber: slice.installmentNumber,
					installmentTotal: slice.installmentTotal,
					notes: input.notes
				})
				.returning({ id: billEntries.id })
				.all();

			tx.insert(billEntryParticipants)
				.values(
					input.participants.map((participant) => ({
						entryId: entry.id,
						memberId: participant.memberId,
						weight: participant.weight
					}))
				)
				.run();
		}
	});

	return { ok: true };
}

/**
 * Instantiate any active installment plan slices not yet present in `referenceMonth`.
 */
export function instantiateInstallmentsForCycle(
	ctx: UserDb,
	referenceMonth: YearMonth
): SyncInstallmentsResult {
	const cycle = ctx.db
		.select({ status: billCycles.status })
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
	if (cycle?.status === 'CLOSED') {
		return { ok: false, error: 'Ciclo fechado não pode receber parcelas.' };
	}

	const activePlans = ctx.db
		.select()
		.from(billInstallmentPlans)
		.where(and(eq(billInstallmentPlans.userId, ctx.userId), eq(billInstallmentPlans.active, true)))
		.all();
	if (activePlans.length === 0) {
		return { ok: true, createdCount: 0 };
	}

	const existingPlanIds = new Set(
		ctx.db
			.select({ installmentPlanId: billEntries.installmentPlanId })
			.from(billEntries)
			.where(
				and(
					eq(billEntries.userId, ctx.userId),
					eq(billEntries.referenceMonth, referenceMonth),
					isNotNull(billEntries.installmentPlanId)
				)
			)
			.all()
			.map((row) => row.installmentPlanId)
			.filter((id): id is number => id !== null)
	);

	const pendingSlices = activePlans
		.filter((plan) => !existingPlanIds.has(plan.id))
		.flatMap((plan) => {
			const slice = generateInstallmentSchedule(
				plan.totalAmount,
				plan.installmentCount,
				plan.firstReferenceMonth
			).find((item) => item.referenceMonth === referenceMonth);
			return slice ? [{ plan, slice }] : [];
		});

	if (pendingSlices.length === 0) {
		return { ok: true, createdCount: 0 };
	}

	const participantRows = ctx.db
		.select({
			planId: billInstallmentPlanParticipants.planId,
			memberId: billInstallmentPlanParticipants.memberId,
			weight: billInstallmentPlanParticipants.weight
		})
		.from(billInstallmentPlanParticipants)
		.where(
			inArray(
				billInstallmentPlanParticipants.planId,
				pendingSlices.map(({ plan }) => plan.id)
			)
		)
		.all();

	const participantsByPlan = new Map<number, WeightedParticipant[]>();
	for (const row of participantRows) {
		const list = participantsByPlan.get(row.planId);
		const participant: WeightedParticipant = { memberId: row.memberId, weight: row.weight };
		if (list) {
			list.push(participant);
		} else {
			participantsByPlan.set(row.planId, [participant]);
		}
	}

	const fallbackMembers = ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.userId, ctx.userId), eq(billMembers.active, true)))
		.all();

	ctx.db.transaction((tx) => {
		for (const { plan, slice } of pendingSlices) {
			const [entry] = tx
				.insert(billEntries)
				.values({
					userId: ctx.userId,
					referenceMonth,
					kind: 'EXPENSE',
					splitScope: plan.splitScope,
					status: 'CONFIRMED',
					description: plan.description,
					date: plan.purchaseDate,
					amount: slice.amount,
					paymentMethodId: plan.paymentMethodId,
					paidByMemberId: plan.paidByMemberId,
					installmentPlanId: plan.id,
					installmentNumber: slice.installmentNumber,
					installmentTotal: slice.installmentTotal,
					notes: plan.notes
				})
				.returning({ id: billEntries.id })
				.all();

			const planParticipants = participantsByPlan.get(plan.id);
			const participantsToCopy =
				planParticipants && planParticipants.length > 0
					? planParticipants
					: fallbackMembers.map((member) => ({ memberId: member.id, weight: ONE }));

			if (participantsToCopy.length > 0) {
				tx.insert(billEntryParticipants)
					.values(
						participantsToCopy.map((participant) => ({
							entryId: entry.id,
							memberId: participant.memberId,
							weight: participant.weight
						}))
					)
					.run();
			}
		}
	});

	return { ok: true, createdCount: pendingSlices.length };
}

/**
 * List all installment plans and monthly future commitments for the current user.
 */
export function listInstallmentPlans(ctx: UserDb): InstallmentPlansOverview {
	const planRows = ctx.db
		.select()
		.from(billInstallmentPlans)
		.where(eq(billInstallmentPlans.userId, ctx.userId))
		.orderBy(desc(billInstallmentPlans.firstReferenceMonth), desc(billInstallmentPlans.id))
		.all();

	if (planRows.length === 0) {
		return {
			plans: [],
			monthlyCommitments: [],
			totalRemainingAmount: ZERO,
			activePlansCount: 0
		};
	}

	const memberNameById = new Map(
		ctx.db
			.select({ id: billMembers.id, name: billMembers.name })
			.from(billMembers)
			.where(eq(billMembers.userId, ctx.userId))
			.all()
			.map((row) => [row.id, row.name])
	);
	const methodById = new Map(
		ctx.db
			.select({
				id: billPaymentMethods.id,
				name: billPaymentMethods.name,
				kind: billPaymentMethods.kind
			})
			.from(billPaymentMethods)
			.where(eq(billPaymentMethods.userId, ctx.userId))
			.all()
			.map((row) => [row.id, row])
	);
	const cycleStatusByMonth = new Map<YearMonth, BillCycleStatus>(
		ctx.db
			.select({ referenceMonth: billCycles.referenceMonth, status: billCycles.status })
			.from(billCycles)
			.where(eq(billCycles.userId, ctx.userId))
			.all()
			.map((row) => [row.referenceMonth, row.status])
	);

	const sliceRows = ctx.db
		.select({
			id: billEntries.id,
			installmentPlanId: billEntries.installmentPlanId,
			referenceMonth: billEntries.referenceMonth,
			installmentNumber: billEntries.installmentNumber,
			installmentTotal: billEntries.installmentTotal,
			amount: billEntries.amount,
			status: billEntries.status
		})
		.from(billEntries)
		.where(and(eq(billEntries.userId, ctx.userId), isNotNull(billEntries.installmentPlanId)))
		.orderBy(asc(billEntries.installmentNumber))
		.all();

	const entryByPlanMonth = new Map<string, (typeof sliceRows)[number]>();
	for (const row of sliceRows) {
		if (row.installmentPlanId === null) continue;
		entryByPlanMonth.set(`${row.installmentPlanId}:${row.referenceMonth}`, row);
	}

	const commitmentMap = new Map<YearMonth, MonthlyInstallmentCommitment>();
	let totalRemainingAmount = ZERO;
	let activePlansCount = 0;

	const plans: InstallmentPlanSummary[] = planRows.map((plan) => {
		const schedule = generateInstallmentSchedule(
			plan.totalAmount,
			plan.installmentCount,
			plan.firstReferenceMonth
		);
		const slices: InstallmentPlanSlice[] = [];
		let closedSlicesCount = 0;
		let openSlicesCount = 0;
		let remainingAmount = ZERO;

		for (const scheduled of schedule) {
			const entry = entryByPlanMonth.get(`${plan.id}:${scheduled.referenceMonth}`);
			const cycleStatus = cycleStatusByMonth.get(scheduled.referenceMonth);
			const hasCycle = cycleStatus !== undefined;
			const isClosedCycle = cycleStatus === 'CLOSED';

			let slice: InstallmentPlanSlice | null = null;
			if (entry) {
				slice = {
					entryId: entry.id,
					referenceMonth: scheduled.referenceMonth,
					installmentNumber: entry.installmentNumber ?? scheduled.installmentNumber,
					installmentTotal: entry.installmentTotal ?? scheduled.installmentTotal,
					amount: entry.amount,
					status: entry.status,
					isClosedCycle,
					hasCycle
				};
			} else if (plan.active && !hasCycle) {
				slice = {
					entryId: null,
					referenceMonth: scheduled.referenceMonth,
					installmentNumber: scheduled.installmentNumber,
					installmentTotal: scheduled.installmentTotal,
					amount: scheduled.amount,
					status: null,
					isClosedCycle: false,
					hasCycle: false
				};
			}

			if (!slice) continue;
			slices.push(slice);

			if (slice.isClosedCycle) {
				closedSlicesCount += 1;
			} else {
				openSlicesCount += 1;
				remainingAmount = remainingAmount.plus(slice.amount);

				const existing = commitmentMap.get(slice.referenceMonth);
				if (existing) {
					existing.totalAmount = existing.totalAmount.plus(slice.amount);
					existing.sliceCount += 1;
				} else {
					commitmentMap.set(slice.referenceMonth, {
						referenceMonth: slice.referenceMonth,
						totalAmount: slice.amount,
						sliceCount: 1,
						isClosed: false,
						hasCycle: slice.hasCycle
					});
				}
			}
		}

		if (openSlicesCount > 0) {
			activePlansCount += 1;
		}
		totalRemainingAmount = totalRemainingAmount.plus(remainingAmount);

		const method =
			plan.paymentMethodId === null ? null : (methodById.get(plan.paymentMethodId) ?? null);
		return {
			id: plan.id,
			description: plan.description,
			totalAmount: plan.totalAmount,
			installmentCount: plan.installmentCount,
			purchaseDate: plan.purchaseDate,
			firstReferenceMonth: plan.firstReferenceMonth,
			paymentMethodId: plan.paymentMethodId,
			paymentMethodName: method?.name ?? null,
			paymentMethodKind: method?.kind ?? null,
			paidByMemberId: plan.paidByMemberId,
			paidByMemberName: memberNameById.get(plan.paidByMemberId) ?? 'Membro removido',
			notes: plan.notes,
			slices,
			closedSlicesCount,
			openSlicesCount,
			remainingAmount
		};
	});

	const monthlyCommitments = Array.from(commitmentMap.values()).sort((a, b) =>
		a.referenceMonth.localeCompare(b.referenceMonth)
	);

	return {
		plans,
		monthlyCommitments,
		totalRemainingAmount,
		activePlansCount
	};
}

/**
 * Cancel all open/future installment slices for a plan while preserving closed-cycle slices.
 */
export function cancelFutureInstallments(ctx: UserDb, planId: number): BillMutationResult {
	const plan = ctx.db
		.select({
			id: billInstallmentPlans.id,
			active: billInstallmentPlans.active,
			totalAmount: billInstallmentPlans.totalAmount,
			installmentCount: billInstallmentPlans.installmentCount,
			firstReferenceMonth: billInstallmentPlans.firstReferenceMonth
		})
		.from(billInstallmentPlans)
		.where(and(eq(billInstallmentPlans.id, planId), eq(billInstallmentPlans.userId, ctx.userId)))
		.get();
	if (!plan) {
		return { ok: false, error: 'Parcelamento não encontrado.' };
	}

	const cycleRows = ctx.db
		.select({ referenceMonth: billCycles.referenceMonth, status: billCycles.status })
		.from(billCycles)
		.where(eq(billCycles.userId, ctx.userId))
		.all();
	const closedMonths = new Set(
		cycleRows.filter((row) => row.status === 'CLOSED').map((row) => row.referenceMonth)
	);
	const allCycleMonths = new Set(cycleRows.map((row) => row.referenceMonth));

	const linkedEntries = ctx.db
		.select({ id: billEntries.id, referenceMonth: billEntries.referenceMonth })
		.from(billEntries)
		.where(and(eq(billEntries.userId, ctx.userId), eq(billEntries.installmentPlanId, planId)))
		.all();

	const openEntryIds: number[] = [];
	let closedCount = 0;

	for (const entry of linkedEntries) {
		if (closedMonths.has(entry.referenceMonth)) {
			closedCount += 1;
		} else {
			openEntryIds.push(entry.id);
		}
	}

	const hasProjectedFuture =
		plan.active &&
		generateInstallmentSchedule(
			plan.totalAmount,
			plan.installmentCount,
			plan.firstReferenceMonth
		).some((slice) => !allCycleMonths.has(slice.referenceMonth));

	if (openEntryIds.length === 0 && !hasProjectedFuture) {
		return { ok: false, error: 'Não há parcelas abertas para cancelar neste plano.' };
	}

	ctx.db.transaction((tx) => {
		if (openEntryIds.length > 0) {
			tx.delete(billEntries)
				.where(and(eq(billEntries.userId, ctx.userId), inArray(billEntries.id, openEntryIds)))
				.run();
		}

		if (closedCount === 0) {
			tx.delete(billInstallmentPlans)
				.where(
					and(eq(billInstallmentPlans.id, planId), eq(billInstallmentPlans.userId, ctx.userId))
				)
				.run();
		} else {
			tx.update(billInstallmentPlans)
				.set({ active: false })
				.where(
					and(eq(billInstallmentPlans.id, planId), eq(billInstallmentPlans.userId, ctx.userId))
				)
				.run();
		}
	});

	return { ok: true };
}
