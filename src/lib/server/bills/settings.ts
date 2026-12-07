/**
 * Tenant-scoped CRUD for family bill-splitting settings: members and payment methods.
 */
import type Decimal from 'decimal.js';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { PaymentMethodKind } from '#lib/bills/types';
import type { UserDb } from '#lib/server/db';
import {
	billCycleMembers,
	billEntries,
	billEntryParticipants,
	billInstallmentPlanParticipants,
	billInstallmentPlans,
	billMembers,
	billPaymentMethods,
	billRecurringTemplateParticipants,
	billRecurringTemplates
} from '#lib/server/db/schema';

export type BillMutationResult = { ok: true } | { ok: false; error: string };

/**
 * Input payload for creating or updating a family member.
 */
export interface BillMemberInput {
	name: string;
	defaultIncome: Decimal | null;
	incomeCapPercent: Decimal | null;
	defaultWeight: Decimal;
	notes: string | null;
}

/**
 * Serialized family member record owned by the current user.
 */
export interface BillMemberRow {
	id: number;
	name: string;
	defaultIncome: Decimal | null;
	incomeCapPercent: Decimal | null;
	defaultWeight: Decimal;
	active: boolean;
	notes: string | null;
}

/**
 * Input payload for creating or updating a payment method.
 */
export interface PaymentMethodInput {
	name: string;
	kind: PaymentMethodKind;
	ownerMemberId: number;
	closingDay: number | null;
	dueDay: number | null;
	notes: string | null;
}

/**
 * Serialized payment method record joined with its owner member name.
 */
export interface PaymentMethodRow {
	id: number;
	name: string;
	kind: PaymentMethodKind;
	ownerMemberId: number;
	ownerMemberName: string;
	closingDay: number | null;
	dueDay: number | null;
	active: boolean;
	notes: string | null;
}

/**
 * List all family members for the current user ordered by active status, then name.
 */
export function listBillMembers(ctx: UserDb): BillMemberRow[] {
	return ctx.db
		.select({
			id: billMembers.id,
			name: billMembers.name,
			defaultIncome: billMembers.defaultIncome,
			incomeCapPercent: billMembers.incomeCapPercent,
			defaultWeight: billMembers.defaultWeight,
			active: billMembers.active,
			notes: billMembers.notes
		})
		.from(billMembers)
		.where(eq(billMembers.userId, ctx.userId))
		.orderBy(desc(billMembers.active), asc(billMembers.name))
		.all();
}

/**
 * Create a new family member for the current user, rejecting duplicate names.
 */
export function createBillMember(ctx: UserDb, data: BillMemberInput): BillMutationResult {
	try {
		ctx.db
			.insert(billMembers)
			.values({
				userId: ctx.userId,
				name: data.name,
				defaultIncome: data.defaultIncome,
				incomeCapPercent: data.incomeCapPercent,
				defaultWeight: data.defaultWeight,
				notes: data.notes
			})
			.run();
		return { ok: true };
	} catch {
		return { ok: false, error: `Membro "${data.name}" já cadastrado.` };
	}
}

/**
 * Update an existing family member owned by the current user.
 */
export function updateBillMember(
	ctx: UserDb,
	memberId: number,
	data: BillMemberInput
): BillMutationResult {
	const existing = ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Membro não encontrado.' };
	}

	try {
		ctx.db
			.update(billMembers)
			.set({
				name: data.name,
				defaultIncome: data.defaultIncome,
				incomeCapPercent: data.incomeCapPercent,
				defaultWeight: data.defaultWeight,
				notes: data.notes
			})
			.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
			.run();
		return { ok: true };
	} catch {
		return { ok: false, error: `Membro "${data.name}" já cadastrado.` };
	}
}

/**
 * Activate or deactivate a family member owned by the current user.
 */
export function setBillMemberActive(ctx: UserDb, memberId: number, active: boolean): boolean {
	const result = ctx.db
		.update(billMembers)
		.set({ active })
		.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
		.run();
	return result.changes > 0;
}

/**
 * Delete a family member only if it has no historical or payment-method references.
 */
export function deleteBillMember(ctx: UserDb, memberId: number): BillMutationResult {
	const existing = ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
		.get();
	if (!existing) {
		return { ok: false, error: 'Membro não encontrado.' };
	}

	if (isMemberReferenced(ctx, memberId)) {
		return {
			ok: false,
			error: 'Este membro já possui vínculos registrados. Desative-o para preservar o histórico.'
		};
	}

	ctx.db
		.delete(billMembers)
		.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
		.run();
	return { ok: true };
}

/**
 * List all payment methods for the current user joined with their owner member's name.
 */
export function listPaymentMethods(ctx: UserDb): PaymentMethodRow[] {
	return ctx.db
		.select({
			id: billPaymentMethods.id,
			name: billPaymentMethods.name,
			kind: billPaymentMethods.kind,
			ownerMemberId: billPaymentMethods.ownerMemberId,
			ownerMemberName: billMembers.name,
			closingDay: billPaymentMethods.closingDay,
			dueDay: billPaymentMethods.dueDay,
			active: billPaymentMethods.active,
			notes: billPaymentMethods.notes
		})
		.from(billPaymentMethods)
		.innerJoin(billMembers, eq(billPaymentMethods.ownerMemberId, billMembers.id))
		.where(eq(billPaymentMethods.userId, ctx.userId))
		.orderBy(desc(billPaymentMethods.active), asc(billPaymentMethods.name))
		.all();
}

/**
 * Create a new payment method for the current user, validating owner membership and unique name.
 */
export function createPaymentMethod(ctx: UserDb, data: PaymentMethodInput): BillMutationResult {
	if (!ownsBillMember(ctx, data.ownerMemberId)) {
		return { ok: false, error: 'Titular inválido ou não pertence à sua conta.' };
	}

	try {
		ctx.db
			.insert(billPaymentMethods)
			.values({
				userId: ctx.userId,
				name: data.name,
				kind: data.kind,
				ownerMemberId: data.ownerMemberId,
				closingDay: data.closingDay,
				dueDay: data.dueDay,
				notes: data.notes
			})
			.run();
		return { ok: true };
	} catch {
		return { ok: false, error: `Meio de pagamento "${data.name}" já cadastrado.` };
	}
}

/**
 * Update an existing payment method owned by the current user.
 */
export function updatePaymentMethod(
	ctx: UserDb,
	paymentMethodId: number,
	data: PaymentMethodInput
): BillMutationResult {
	const existing = ctx.db
		.select({ id: billPaymentMethods.id })
		.from(billPaymentMethods)
		.where(
			and(eq(billPaymentMethods.id, paymentMethodId), eq(billPaymentMethods.userId, ctx.userId))
		)
		.get();
	if (!existing) {
		return { ok: false, error: 'Meio de pagamento não encontrado.' };
	}

	if (!ownsBillMember(ctx, data.ownerMemberId)) {
		return { ok: false, error: 'Titular inválido ou não pertence à sua conta.' };
	}

	try {
		ctx.db
			.update(billPaymentMethods)
			.set({
				name: data.name,
				kind: data.kind,
				ownerMemberId: data.ownerMemberId,
				closingDay: data.closingDay,
				dueDay: data.dueDay,
				notes: data.notes
			})
			.where(
				and(eq(billPaymentMethods.id, paymentMethodId), eq(billPaymentMethods.userId, ctx.userId))
			)
			.run();
		return { ok: true };
	} catch {
		return { ok: false, error: `Meio de pagamento "${data.name}" já cadastrado.` };
	}
}

/**
 * Activate or deactivate a payment method owned by the current user.
 */
export function setPaymentMethodActive(
	ctx: UserDb,
	paymentMethodId: number,
	active: boolean
): boolean {
	const result = ctx.db
		.update(billPaymentMethods)
		.set({ active })
		.where(
			and(eq(billPaymentMethods.id, paymentMethodId), eq(billPaymentMethods.userId, ctx.userId))
		)
		.run();
	return result.changes > 0;
}

/**
 * Delete a payment method only if it has no recurring templates, installment plans, or entries.
 */
export function deletePaymentMethod(ctx: UserDb, paymentMethodId: number): BillMutationResult {
	const existing = ctx.db
		.select({ id: billPaymentMethods.id })
		.from(billPaymentMethods)
		.where(
			and(eq(billPaymentMethods.id, paymentMethodId), eq(billPaymentMethods.userId, ctx.userId))
		)
		.get();
	if (!existing) {
		return { ok: false, error: 'Meio de pagamento não encontrado.' };
	}

	if (isPaymentMethodReferenced(ctx, paymentMethodId)) {
		return {
			ok: false,
			error:
				'Este meio de pagamento já possui lançamentos vinculados. Desative-o para preservar o histórico.'
		};
	}

	ctx.db
		.delete(billPaymentMethods)
		.where(
			and(eq(billPaymentMethods.id, paymentMethodId), eq(billPaymentMethods.userId, ctx.userId))
		)
		.run();
	return { ok: true };
}

/**
 * Check whether a member ID belongs to the current user.
 */
function ownsBillMember(ctx: UserDb, memberId: number): boolean {
	const row = ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.id, memberId), eq(billMembers.userId, ctx.userId)))
		.get();
	return Boolean(row);
}

/**
 * Check whether a member is referenced by any payment method, template, cycle, installment, or entry.
 */
function isMemberReferenced(ctx: UserDb, memberId: number): boolean {
	const checks = [
		ctx.db
			.select({ id: billPaymentMethods.id })
			.from(billPaymentMethods)
			.where(
				and(
					eq(billPaymentMethods.ownerMemberId, memberId),
					eq(billPaymentMethods.userId, ctx.userId)
				)
			)
			.get(),
		ctx.db
			.select({ id: billRecurringTemplates.id })
			.from(billRecurringTemplates)
			.where(
				and(
					eq(billRecurringTemplates.paidByMemberId, memberId),
					eq(billRecurringTemplates.userId, ctx.userId)
				)
			)
			.get(),
		ctx.db
			.select({ id: billRecurringTemplateParticipants.memberId })
			.from(billRecurringTemplateParticipants)
			.where(eq(billRecurringTemplateParticipants.memberId, memberId))
			.get(),
		ctx.db
			.select({ id: billCycleMembers.memberId })
			.from(billCycleMembers)
			.where(eq(billCycleMembers.memberId, memberId))
			.get(),
		ctx.db
			.select({ id: billInstallmentPlanParticipants.memberId })
			.from(billInstallmentPlanParticipants)
			.where(eq(billInstallmentPlanParticipants.memberId, memberId))
			.get(),
		ctx.db
			.select({ id: billInstallmentPlans.id })
			.from(billInstallmentPlans)
			.where(
				and(
					eq(billInstallmentPlans.paidByMemberId, memberId),
					eq(billInstallmentPlans.userId, ctx.userId)
				)
			)
			.get(),
		ctx.db
			.select({ id: billEntries.id })
			.from(billEntries)
			.where(and(eq(billEntries.paidByMemberId, memberId), eq(billEntries.userId, ctx.userId)))
			.get(),
		ctx.db
			.select({ id: billEntryParticipants.memberId })
			.from(billEntryParticipants)
			.where(eq(billEntryParticipants.memberId, memberId))
			.get()
	];

	return checks.some(Boolean);
}

/**
 * Check whether a payment method is referenced by any recurring template, installment plan, or entry.
 */
function isPaymentMethodReferenced(ctx: UserDb, paymentMethodId: number): boolean {
	const checks = [
		ctx.db
			.select({ id: billRecurringTemplates.id })
			.from(billRecurringTemplates)
			.where(
				and(
					eq(billRecurringTemplates.paymentMethodId, paymentMethodId),
					eq(billRecurringTemplates.userId, ctx.userId)
				)
			)
			.get(),
		ctx.db
			.select({ id: billInstallmentPlans.id })
			.from(billInstallmentPlans)
			.where(
				and(
					eq(billInstallmentPlans.paymentMethodId, paymentMethodId),
					eq(billInstallmentPlans.userId, ctx.userId)
				)
			)
			.get(),
		ctx.db
			.select({ id: billEntries.id })
			.from(billEntries)
			.where(
				and(eq(billEntries.paymentMethodId, paymentMethodId), eq(billEntries.userId, ctx.userId))
			)
			.get()
	];

	return checks.some(Boolean);
}
