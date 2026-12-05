/**
 * Tenant-scoped CRUD for monthly rateio ledger entries and weighted participants.
 */
import type Decimal from 'decimal.js';
import { and, eq } from 'drizzle-orm';
import {
	ALLOWED_PAYMENT_METHOD_KINDS,
	type BillEntryKind,
	type BillSplitScope,
	type WeightedParticipant
} from '#lib/bills/types';
import type { YearMonth } from '#lib/bills/year-month';
import { ZERO } from '#lib/finance/decimal';
import type { UserDb } from '#lib/server/db';
import {
	billCycles,
	billEntries,
	billEntryParticipants,
	billMembers,
	billPaymentMethods
} from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import type { BillMutationResult } from './settings';

/**
 * Validated input payload for creating or updating a cycle ledger entry.
 */
export interface BillEntryInput {
	referenceMonth: YearMonth;
	kind: BillEntryKind;
	splitScope: BillSplitScope;
	description: string;
	date: IsoDate;
	amount: Decimal;
	paymentMethodId: number | null;
	paidByMemberId: number;
	participants: readonly WeightedParticipant[];
	notes: string | null;
}

type PreparedEntryResult =
	| {
			ok: true;
			effectiveScope: BillSplitScope;
			effectivePaymentMethodId: number | null;
			effectivePaidByMemberId: number;
	  }
	| { ok: false; error: string };

/**
 * Create a new confirmed entry with weighted participants inside an open cycle.
 */
export function createBillEntry(ctx: UserDb, input: BillEntryInput): BillMutationResult {
	if (isCycleClosed(ctx, input.referenceMonth)) {
		return { ok: false, error: 'Ciclo fechado não aceita novos lançamentos.' };
	}

	const prepared = prepareEntryInput(ctx, input);
	if (!prepared.ok) {
		return prepared;
	}

	ctx.db.transaction((tx) => {
		const [created] = tx
			.insert(billEntries)
			.values({
				userId: ctx.userId,
				referenceMonth: input.referenceMonth,
				kind: input.kind,
				splitScope: prepared.effectiveScope,
				status: 'CONFIRMED',
				description: input.description,
				date: input.date,
				amount: input.amount,
				paymentMethodId: prepared.effectivePaymentMethodId,
				paidByMemberId: prepared.effectivePaidByMemberId,
				notes: input.notes
			})
			.returning({ id: billEntries.id })
			.all();

		insertEntryParticipants(tx, created.id, input.participants);
	});

	return { ok: true };
}

/**
 * Update an existing entry and replace its participant weights inside an open cycle.
 */
export function updateBillEntry(
	ctx: UserDb,
	entryId: number,
	input: Omit<BillEntryInput, 'referenceMonth'>
): BillMutationResult {
	const existing = ctx.db
		.select({ id: billEntries.id, referenceMonth: billEntries.referenceMonth })
		.from(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Lançamento não encontrado.' };
	}

	if (isCycleClosed(ctx, existing.referenceMonth)) {
		return { ok: false, error: 'Ciclo fechado não permite editar lançamentos.' };
	}

	const prepared = prepareEntryInput(ctx, input);
	if (!prepared.ok) {
		return prepared;
	}

	ctx.db.transaction((tx) => {
		tx.update(billEntries)
			.set({
				kind: input.kind,
				splitScope: prepared.effectiveScope,
				status: 'CONFIRMED',
				description: input.description,
				date: input.date,
				amount: input.amount,
				paymentMethodId: prepared.effectivePaymentMethodId,
				paidByMemberId: prepared.effectivePaidByMemberId,
				notes: input.notes
			})
			.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
			.run();

		tx.delete(billEntryParticipants).where(eq(billEntryParticipants.entryId, entryId)).run();
		insertEntryParticipants(tx, entryId, input.participants);
	});

	return { ok: true };
}

/**
 * Confirm a pending recurring entry by setting its final positive amount and marking it confirmed.
 */
export function confirmPendingBillEntry(
	ctx: UserDb,
	entryId: number,
	amount: Decimal
): BillMutationResult {
	if (!amount.gt(ZERO)) {
		return { ok: false, error: 'O valor confirmado deve ser maior que zero.' };
	}

	const existing = ctx.db
		.select({ id: billEntries.id, referenceMonth: billEntries.referenceMonth })
		.from(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Lançamento não encontrado.' };
	}

	if (isCycleClosed(ctx, existing.referenceMonth)) {
		return { ok: false, error: 'Ciclo fechado não permite confirmar lançamentos.' };
	}

	ctx.db
		.update(billEntries)
		.set({ amount, status: 'CONFIRMED' })
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.run();

	return { ok: true };
}

/**
 * Delete an entry from an open cycle.
 */
export function deleteBillEntry(ctx: UserDb, entryId: number): BillMutationResult {
	const existing = ctx.db
		.select({ id: billEntries.id, referenceMonth: billEntries.referenceMonth })
		.from(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Lançamento não encontrado.' };
	}

	if (isCycleClosed(ctx, existing.referenceMonth)) {
		return { ok: false, error: 'Ciclo fechado não permite remover lançamentos.' };
	}

	ctx.db
		.delete(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.run();
	return { ok: true };
}

/**
 * Insert weighted participant rows for an entry inside a transaction.
 */
function insertEntryParticipants(
	tx: Parameters<Parameters<UserDb['db']['transaction']>[0]>[0],
	entryId: number,
	participants: readonly WeightedParticipant[]
): void {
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

/**
 * Check whether a cycle exists for `referenceMonth` and is already closed.
 */
function isCycleClosed(ctx: UserDb, referenceMonth: YearMonth): boolean {
	const cycle = ctx.db
		.select({ status: billCycles.status })
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
	return cycle?.status === 'CLOSED';
}

/**
 * Validate amount, payment method rules, participant list, and tenant ownership,
 * returning normalized scope, paymentMethodId, and paidByMemberId.
 */
function prepareEntryInput(
	ctx: UserDb,
	input: Omit<BillEntryInput, 'referenceMonth'>
): PreparedEntryResult {
	if (!input.amount.gt(ZERO)) {
		return { ok: false, error: 'O valor do lançamento deve ser maior que zero.' };
	}
	if (input.participants.length === 0) {
		return { ok: false, error: 'Selecione ao menos um participante para o lançamento.' };
	}

	const ownedMemberIds = new Set(
		ctx.db
			.select({ id: billMembers.id })
			.from(billMembers)
			.where(eq(billMembers.userId, ctx.userId))
			.all()
			.map((row) => row.id)
	);

	if (!ownedMemberIds.has(input.paidByMemberId)) {
		return { ok: false, error: 'Pagador inválido ou não pertence à sua conta.' };
	}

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

	const effectiveScope: BillSplitScope = input.kind === 'CASH_INFLOW' ? 'SHARED' : input.splitScope;

	if (input.kind === 'CASH_INFLOW') {
		return {
			ok: true,
			effectiveScope,
			effectivePaymentMethodId: null,
			effectivePaidByMemberId: input.paidByMemberId
		};
	}

	if (input.paymentMethodId === null) {
		return { ok: false, error: 'Selecione um meio de pagamento para este lançamento.' };
	}

	const method = ctx.db
		.select({
			id: billPaymentMethods.id,
			kind: billPaymentMethods.kind,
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

	if (!ALLOWED_PAYMENT_METHOD_KINDS[input.kind].includes(method.kind)) {
		return {
			ok: false,
			error: 'Este meio de pagamento não é permitido para o tipo de lançamento selecionado.'
		};
	}

	const effectivePaidByMemberId =
		input.kind === 'DIRECT_EXPENSE' ? input.paidByMemberId : method.ownerMemberId;

	return {
		ok: true,
		effectiveScope,
		effectivePaymentMethodId: method.id,
		effectivePaidByMemberId
	};
}
