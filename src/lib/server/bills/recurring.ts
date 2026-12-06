/**
 * Tenant-scoped CRUD for recurring household bill templates and cycle instantiation.
 */
import type Decimal from 'decimal.js';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { PaymentMethodKind, RecurringAmountMode, WeightedParticipant } from '#lib/bills/types';
import { buildIsoDateInMonth, type YearMonth } from '#lib/bills/year-month';
import { ONE, ZERO } from '#lib/finance/decimal';
import type { UserDb } from '#lib/server/db';
import {
	billCycles,
	billEntries,
	billEntryParticipants,
	billMembers,
	billPaymentMethods,
	billRecurringTemplateParticipants,
	billRecurringTemplates
} from '#lib/server/db/schema';
import type { BillEntryParticipantRow } from './cycles';
import type { BillMutationResult } from './settings';

/**
 * Validated input payload for creating or updating a recurring household bill template.
 */
export interface RecurringTemplateInput {
	name: string;
	dueDay: number;
	amountMode: RecurringAmountMode;
	defaultAmount: Decimal | null;
	paymentMethodId: number | null;
	paidByMemberId: number;
	participants: readonly WeightedParticipant[];
	notes: string | null;
}

/**
 * Serialized recurring household bill template with resolved method, payer, and participants.
 */
export interface RecurringTemplateRow {
	id: number;
	name: string;
	dueDay: number;
	amountMode: RecurringAmountMode;
	defaultAmount: Decimal | null;
	paymentMethodId: number | null;
	paymentMethodName: string | null;
	paymentMethodKind: PaymentMethodKind | null;
	paidByMemberId: number;
	paidByMemberName: string;
	active: boolean;
	notes: string | null;
	participants: BillEntryParticipantRow[];
}

/**
 * Result of instantiating missing active recurring household bills into a cycle.
 */
export type SyncRecurringResult = { ok: true; createdCount: number } | { ok: false; error: string };

type PreparedTemplateResult =
	| {
			ok: true;
			paymentMethodId: number | null;
			paidByMemberId: number;
			defaultAmount: Decimal | null;
	  }
	| { ok: false; error: string };

/**
 * List all recurring household bill templates owned by the current user.
 */
export function listRecurringTemplates(ctx: UserDb): RecurringTemplateRow[] {
	const templates = ctx.db
		.select()
		.from(billRecurringTemplates)
		.where(eq(billRecurringTemplates.userId, ctx.userId))
		.orderBy(asc(billRecurringTemplates.dueDay), asc(billRecurringTemplates.name))
		.all();

	if (templates.length === 0) {
		return [];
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

	const participantRows = ctx.db
		.select({
			templateId: billRecurringTemplateParticipants.templateId,
			memberId: billRecurringTemplateParticipants.memberId,
			weight: billRecurringTemplateParticipants.weight
		})
		.from(billRecurringTemplateParticipants)
		.innerJoin(
			billRecurringTemplates,
			eq(billRecurringTemplateParticipants.templateId, billRecurringTemplates.id)
		)
		.where(eq(billRecurringTemplates.userId, ctx.userId))
		.all();

	const participantsByTemplate = new Map<number, BillEntryParticipantRow[]>();
	for (const row of participantRows) {
		const participant: BillEntryParticipantRow = {
			memberId: row.memberId,
			memberName: memberNameById.get(row.memberId) ?? 'Membro removido',
			weight: row.weight
		};
		const list = participantsByTemplate.get(row.templateId);
		if (list) {
			list.push(participant);
		} else {
			participantsByTemplate.set(row.templateId, [participant]);
		}
	}

	return templates.map((template) => {
		const method =
			template.paymentMethodId === null ? null : (methodById.get(template.paymentMethodId) ?? null);
		return {
			id: template.id,
			name: template.name,
			dueDay: template.dueDay,
			amountMode: template.amountMode,
			defaultAmount: template.defaultAmount,
			paymentMethodId: template.paymentMethodId,
			paymentMethodName: method?.name ?? null,
			paymentMethodKind: method?.kind ?? null,
			paidByMemberId: template.paidByMemberId,
			paidByMemberName: memberNameById.get(template.paidByMemberId) ?? 'Membro removido',
			active: template.active,
			notes: template.notes,
			participants: participantsByTemplate.get(template.id) ?? []
		};
	});
}

/**
 * Create a new recurring household bill template with default participants.
 */
export function createRecurringTemplate(
	ctx: UserDb,
	input: RecurringTemplateInput
): BillMutationResult {
	const existing = ctx.db
		.select({ id: billRecurringTemplates.id })
		.from(billRecurringTemplates)
		.where(
			and(
				eq(billRecurringTemplates.userId, ctx.userId),
				eq(billRecurringTemplates.name, input.name)
			)
		)
		.get();
	if (existing) {
		return { ok: false, error: `Já existe uma conta fixa chamada "${input.name}".` };
	}

	const prepared = prepareRecurringTemplateInput(ctx, input);
	if (!prepared.ok) {
		return prepared;
	}

	ctx.db.transaction((tx) => {
		const [created] = tx
			.insert(billRecurringTemplates)
			.values({
				userId: ctx.userId,
				name: input.name,
				dueDay: input.dueDay,
				amountMode: input.amountMode,
				defaultAmount: prepared.defaultAmount,
				paymentMethodId: prepared.paymentMethodId,
				paidByMemberId: prepared.paidByMemberId,
				active: true,
				notes: input.notes
			})
			.returning({ id: billRecurringTemplates.id })
			.all();

		insertTemplateParticipants(tx, created.id, input.participants);
	});

	return { ok: true };
}

/**
 * Update an existing recurring household bill template and replace its default participants.
 */
export function updateRecurringTemplate(
	ctx: UserDb,
	templateId: number,
	input: RecurringTemplateInput
): BillMutationResult {
	const target = ctx.db
		.select({ id: billRecurringTemplates.id })
		.from(billRecurringTemplates)
		.where(
			and(eq(billRecurringTemplates.id, templateId), eq(billRecurringTemplates.userId, ctx.userId))
		)
		.get();
	if (!target) {
		return { ok: false, error: 'Conta fixa não encontrada.' };
	}

	const duplicate = ctx.db
		.select({ id: billRecurringTemplates.id })
		.from(billRecurringTemplates)
		.where(
			and(
				eq(billRecurringTemplates.userId, ctx.userId),
				eq(billRecurringTemplates.name, input.name),
				ne(billRecurringTemplates.id, templateId)
			)
		)
		.get();
	if (duplicate) {
		return { ok: false, error: `Já existe uma conta fixa chamada "${input.name}".` };
	}

	const prepared = prepareRecurringTemplateInput(ctx, input);
	if (!prepared.ok) {
		return prepared;
	}

	ctx.db.transaction((tx) => {
		tx.update(billRecurringTemplates)
			.set({
				name: input.name,
				dueDay: input.dueDay,
				amountMode: input.amountMode,
				defaultAmount: prepared.defaultAmount,
				paymentMethodId: prepared.paymentMethodId,
				paidByMemberId: prepared.paidByMemberId,
				notes: input.notes
			})
			.where(
				and(
					eq(billRecurringTemplates.id, templateId),
					eq(billRecurringTemplates.userId, ctx.userId)
				)
			)
			.run();

		tx.delete(billRecurringTemplateParticipants)
			.where(eq(billRecurringTemplateParticipants.templateId, templateId))
			.run();
		insertTemplateParticipants(tx, templateId, input.participants);
	});

	return { ok: true };
}

/**
 * Toggle whether a recurring household bill template is active for future cycles.
 */
export function toggleRecurringTemplateActive(
	ctx: UserDb,
	templateId: number,
	active: boolean
): BillMutationResult {
	const updated = ctx.db
		.update(billRecurringTemplates)
		.set({ active })
		.where(
			and(eq(billRecurringTemplates.id, templateId), eq(billRecurringTemplates.userId, ctx.userId))
		)
		.returning({ id: billRecurringTemplates.id })
		.all();
	if (updated.length === 0) {
		return { ok: false, error: 'Conta fixa não encontrada.' };
	}
	return { ok: true };
}

/**
 * Delete a recurring household bill template (already instantiated cycle entries remain untouched).
 */
export function deleteRecurringTemplate(ctx: UserDb, templateId: number): BillMutationResult {
	const deleted = ctx.db
		.delete(billRecurringTemplates)
		.where(
			and(eq(billRecurringTemplates.id, templateId), eq(billRecurringTemplates.userId, ctx.userId))
		)
		.returning({ id: billRecurringTemplates.id })
		.all();
	if (deleted.length === 0) {
		return { ok: false, error: 'Conta fixa não encontrada.' };
	}
	return { ok: true };
}

/**
 * Instantiate any active recurring household bill templates not yet present in `referenceMonth`.
 */
export function instantiateRecurringBillsForCycle(
	ctx: UserDb,
	referenceMonth: YearMonth
): SyncRecurringResult {
	const cycle = ctx.db
		.select({ status: billCycles.status })
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
	if (cycle?.status === 'CLOSED') {
		return { ok: false, error: 'Ciclo fechado não pode receber contas fixas.' };
	}

	const activeTemplates = listRecurringTemplates(ctx).filter((template) => template.active);
	if (activeTemplates.length === 0) {
		return { ok: true, createdCount: 0 };
	}

	const existingTemplateIds = new Set(
		ctx.db
			.select({ recurringTemplateId: billEntries.recurringTemplateId })
			.from(billEntries)
			.where(
				and(eq(billEntries.userId, ctx.userId), eq(billEntries.referenceMonth, referenceMonth))
			)
			.all()
			.map((row) => row.recurringTemplateId)
			.filter((id): id is number => id !== null)
	);

	const missingTemplates = activeTemplates.filter(
		(template) => !existingTemplateIds.has(template.id)
	);
	if (missingTemplates.length === 0) {
		return { ok: true, createdCount: 0 };
	}

	const fallbackMembers = ctx.db
		.select({ id: billMembers.id })
		.from(billMembers)
		.where(and(eq(billMembers.userId, ctx.userId), eq(billMembers.active, true)))
		.all();

	ctx.db.transaction((tx) => {
		for (const template of missingTemplates) {
			const isFixed = template.amountMode === 'FIXED' && Boolean(template.defaultAmount?.gt(ZERO));
			const [entry] = tx
				.insert(billEntries)
				.values({
					userId: ctx.userId,
					referenceMonth,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: isFixed ? 'CONFIRMED' : 'PENDING',
					description: template.name,
					date: buildIsoDateInMonth(referenceMonth, template.dueDay),
					amount: template.defaultAmount ?? ZERO,
					paymentMethodId: template.paymentMethodId,
					paidByMemberId: template.paidByMemberId,
					recurringTemplateId: template.id,
					notes: template.notes
				})
				.returning({ id: billEntries.id })
				.all();

			const participantsToCopy =
				template.participants.length > 0
					? template.participants.map((p) => ({ memberId: p.memberId, weight: p.weight }))
					: fallbackMembers.map((m) => ({ memberId: m.id, weight: ONE }));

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

	return { ok: true, createdCount: missingTemplates.length };
}

/**
 * Insert weighted participant rows for a recurring template inside a transaction.
 */
function insertTemplateParticipants(
	tx: Parameters<Parameters<UserDb['db']['transaction']>[0]>[0],
	templateId: number,
	participants: readonly WeightedParticipant[]
): void {
	tx.insert(billRecurringTemplateParticipants)
		.values(
			participants.map((participant) => ({
				templateId,
				memberId: participant.memberId,
				weight: participant.weight
			}))
		)
		.run();
}

/**
 * Validate recurring template due day, amount mode, payment method, and participant ownership.
 */
function prepareRecurringTemplateInput(
	ctx: UserDb,
	input: RecurringTemplateInput
): PreparedTemplateResult {
	if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
		return { ok: false, error: 'O dia de vencimento deve ser entre 1 e 31.' };
	}

	if (input.amountMode === 'FIXED') {
		if (!input.defaultAmount?.gt(ZERO)) {
			return {
				ok: false,
				error: 'Informe um valor padrão maior que zero para contas de valor fixo.'
			};
		}
	} else if (input.defaultAmount !== null && !input.defaultAmount.gt(ZERO)) {
		return {
			ok: false,
			error: 'Quando preenchido, o valor estimado deve ser maior que zero.'
		};
	}

	if (input.participants.length === 0) {
		return { ok: false, error: 'Selecione ao menos um participante para a conta fixa.' };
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
			return { ok: false, error: 'Participante duplicado na conta fixa.' };
		}
		if (!participant.weight.gt(ZERO)) {
			return { ok: false, error: 'O peso de cada participante deve ser maior que zero.' };
		}
		seenParticipants.add(participant.memberId);
	}

	if (input.paymentMethodId === null) {
		if (!ownedMemberIds.has(input.paidByMemberId)) {
			return { ok: false, error: 'Pagador inválido ou não pertence à sua conta.' };
		}
		return {
			ok: true,
			paymentMethodId: null,
			paidByMemberId: input.paidByMemberId,
			defaultAmount: input.defaultAmount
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
				eq(billPaymentMethods.id, input.paymentMethodId),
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
		paidByMemberId: method.ownerMemberId,
		defaultAmount: input.defaultAmount
	};
}
