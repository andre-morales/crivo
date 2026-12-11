/**
 * Tenant-scoped CRUD for monthly rateio ledger entries and weighted participants.
 */
import type Decimal from 'decimal.js';
import { and, eq } from 'drizzle-orm';
import type { BillEntryKind, BillSplitScope, WeightedParticipant } from '#lib/bills/types';
import type { YearMonth } from '#lib/bills/year-month';
import { ZERO } from '#lib/utils/decimal';
import type { UserDb } from '#lib/server/db';
import { billEntries, billEntryParticipants } from '#lib/server/db/schema';
import type { IsoDate } from '#lib/utils/date';
import {
	insertEntryParticipants,
	isCycleClosed,
	validateParticipantsAndPaymentSource
} from './helpers';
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
				...toConfirmedEntryFields(input, prepared)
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
	const guard = requireMutableEntry(ctx, entryId, 'editar');
	if (!guard.ok) {
		return guard;
	}

	const prepared = prepareEntryInput(ctx, input);
	if (!prepared.ok) {
		return prepared;
	}

	ctx.db.transaction((tx) => {
		tx.update(billEntries)
			.set(toConfirmedEntryFields(input, prepared))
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

	const guard = requireMutableEntry(ctx, entryId, 'confirmar');
	if (!guard.ok) {
		return guard;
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
	const guard = requireMutableEntry(ctx, entryId, 'remover');
	if (!guard.ok) {
		return guard;
	}

	ctx.db
		.delete(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.run();
	return { ok: true };
}

/**
 * Build the shared column payload for confirmed `bill_entries` inserts and updates.
 */
function toConfirmedEntryFields(
	input: Omit<BillEntryInput, 'referenceMonth'>,
	prepared: Extract<PreparedEntryResult, { ok: true }>
) {
	return {
		kind: input.kind,
		splitScope: prepared.effectiveScope,
		status: 'CONFIRMED' as const,
		description: input.description,
		date: input.date,
		amount: input.amount,
		paymentMethodId: prepared.effectivePaymentMethodId,
		paidByMemberId: prepared.effectivePaidByMemberId,
		notes: input.notes
	};
}

/**
 * Verify an entry belongs to the current user and sits inside an open cycle.
 */
function requireMutableEntry(ctx: UserDb, entryId: number, actionVerb: string): BillMutationResult {
	const existing = ctx.db
		.select({ id: billEntries.id, referenceMonth: billEntries.referenceMonth })
		.from(billEntries)
		.where(and(eq(billEntries.id, entryId), eq(billEntries.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Lançamento não encontrado.' };
	}

	if (isCycleClosed(ctx, existing.referenceMonth)) {
		return { ok: false, error: `Ciclo fechado não permite ${actionVerb} lançamentos.` };
	}

	return { ok: true };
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

	const validated = validateParticipantsAndPaymentSource(ctx, {
		participants: input.participants,
		paymentMethodId: input.paymentMethodId,
		paidByMemberId: input.paidByMemberId,
		ignorePaymentMethod: input.kind === 'CASH_INFLOW',
		emptyParticipantsError: 'Selecione ao menos um participante para o lançamento.',
		duplicateParticipantError: 'Participante duplicado no lançamento.'
	});
	if (!validated.ok) {
		return validated;
	}

	const effectiveScope: BillSplitScope = input.kind === 'CASH_INFLOW' ? 'SHARED' : input.splitScope;

	return {
		ok: true,
		effectiveScope,
		effectivePaymentMethodId: validated.paymentMethodId,
		effectivePaidByMemberId: validated.paidByMemberId
	};
}
