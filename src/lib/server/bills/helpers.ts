/**
 * Shared tenant-scoped persistence helpers for bills entries, installments,
 * recurring templates, and cycles.
 */
import { and, eq } from 'drizzle-orm';
import type { BillCycleStatus, PaymentMethodKind, WeightedParticipant } from '#lib/bills/types';
import type { YearMonth } from '#lib/bills/year-month';
import type { UserDb } from '#lib/server/db';
import {
	billCycles,
	billEntryParticipants,
	billMembers,
	billPaymentMethods
} from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import { ONE, ZERO } from '#lib/utils/decimal';

/**
 * Drizzle transaction handle derived from `UserDb['db']['transaction']`.
 */
export type BillTx = Parameters<Parameters<UserDb['db']['transaction']>[0]>[0];

/**
 * Validation result for bills participant lists and payment-source ownership.
 */
export type PaymentSourceValidationResult =
	| { ok: true; paymentMethodId: number | null; paidByMemberId: number }
	| { ok: false; error: string };

/**
 * Compact tenant lookup maps for member names and payment method metadata.
 */
export interface BillsLookupMaps {
	memberNameById: Map<number, string>;
	methodById: Map<number, { id: number; name: string; kind: PaymentMethodKind }>;
}

interface OwnedBillCycle {
	id: number;
	referenceMonth: YearMonth;
	status: BillCycleStatus;
	closedDate: IsoDate | null;
	notes: string | null;
}

const OWNED_CYCLE_COLUMNS = {
	id: billCycles.id,
	referenceMonth: billCycles.referenceMonth,
	status: billCycles.status,
	closedDate: billCycles.closedDate,
	notes: billCycles.notes
};

/**
 * Find a tenant-owned cycle by primary key.
 */
export function findOwnedBillCycleById(ctx: UserDb, cycleId: number): OwnedBillCycle | undefined {
	return ctx.db
		.select(OWNED_CYCLE_COLUMNS)
		.from(billCycles)
		.where(and(eq(billCycles.id, cycleId), eq(billCycles.userId, ctx.userId)))
		.get();
}

/**
 * Find a tenant-owned cycle by its `YYYY-MM` reference month.
 */
export function findOwnedBillCycleByMonth(
	ctx: UserDb,
	referenceMonth: YearMonth
): OwnedBillCycle | undefined {
	return ctx.db
		.select(OWNED_CYCLE_COLUMNS)
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
}

/**
 * Check whether a cycle exists for `referenceMonth` and is already closed.
 */
export function isCycleClosed(ctx: UserDb, referenceMonth: YearMonth): boolean {
	return findOwnedBillCycleByMonth(ctx, referenceMonth)?.status === 'CLOSED';
}

/**
 * Load the set of all `bill_members` IDs owned by the current tenant.
 */
export function loadOwnedMemberIds(ctx: UserDb): Set<number> {
	return new Set(
		ctx.db
			.select({ id: billMembers.id })
			.from(billMembers)
			.where(eq(billMembers.userId, ctx.userId))
			.all()
			.map((row) => row.id)
	);
}

/**
 * Load compact lookup maps of tenant member names and payment methods.
 */
export function loadMemberAndMethodLookups(ctx: UserDb): BillsLookupMaps {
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
	return { memberNameById, methodById };
}

/**
 * Validate participant ownership/uniqueness/weights and resolve tenant-owned payment source.
 */
export function validateParticipantsAndPaymentSource(
	ctx: UserDb,
	params: {
		participants: readonly WeightedParticipant[];
		paymentMethodId: number | null;
		paidByMemberId: number;
		ignorePaymentMethod?: boolean;
		emptyParticipantsError: string;
		duplicateParticipantError: string;
	}
): PaymentSourceValidationResult {
	if (params.participants.length === 0) {
		return { ok: false, error: params.emptyParticipantsError };
	}

	const ownedMemberIds = loadOwnedMemberIds(ctx);
	const seenParticipants = new Set<number>();
	for (const participant of params.participants) {
		if (!ownedMemberIds.has(participant.memberId)) {
			return { ok: false, error: 'Participante inválido ou não pertence à sua conta.' };
		}
		if (seenParticipants.has(participant.memberId)) {
			return { ok: false, error: params.duplicateParticipantError };
		}
		if (!participant.weight.gt(ZERO)) {
			return { ok: false, error: 'O peso de cada participante deve ser maior que zero.' };
		}
		seenParticipants.add(participant.memberId);
	}

	if (params.ignorePaymentMethod || params.paymentMethodId === null) {
		if (!ownedMemberIds.has(params.paidByMemberId)) {
			return { ok: false, error: 'Pagador inválido ou não pertence à sua conta.' };
		}
		return {
			ok: true,
			paymentMethodId: null,
			paidByMemberId: params.paidByMemberId
		};
	}

	const method = ctx.db
		.select({
			id: billPaymentMethods.id,
			ownerMemberId: billPaymentMethods.ownerMemberId
		})
		.from(billPaymentMethods)
		.where(
			and(
				eq(billPaymentMethods.id, params.paymentMethodId),
				eq(billPaymentMethods.userId, ctx.userId)
			)
		)
		.get();
	if (!method) {
		return { ok: false, error: 'Meio de pagamento inválido ou não pertence à sua conta.' };
	}

	return {
		ok: true,
		paymentMethodId: method.id,
		paidByMemberId: method.ownerMemberId
	};
}

/**
 * Load active tenant member IDs as default equal-weight fallback participants.
 */
export function loadFallbackActiveParticipants(ctx: UserDb): WeightedParticipant[] {
	return ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.userId, ctx.userId), eq(billMembers.active, true)))
		.all()
		.map((member) => ({ memberId: member.id, weight: ONE }));
}

/**
 * Insert weighted participant rows for an entry inside a transaction (no-op if empty).
 */
export function insertEntryParticipants(
	tx: BillTx,
	entryId: number,
	participants: readonly WeightedParticipant[]
): void {
	if (participants.length === 0) {
		return;
	}
	tx.insert(billEntryParticipants)
		.values(
			participants.map((participant) => ({
				entryId,
				memberId: participant.memberId,
				weight: participant.weight
			}))
		)
		.run();
}
