import { fail, redirect } from '@sveltejs/kit';
import { getCurrentYearMonth, toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { requireUserDb } from '#lib/server/auth/session';
import {
	deleteBillCycle,
	getCycleWorkspace,
	openBillCycle,
	saveCycleMembers
} from '#lib/server/bills/cycles';
import {
	confirmPendingBillEntry,
	createBillEntry,
	deleteBillEntry,
	updateBillEntry
} from '#lib/server/bills/entries';
import { closeBillCycle } from '#lib/server/bills/history';
import { createInstallmentPlan } from '#lib/server/bills/installments';
import { instantiateRecurringBillsForCycle } from '#lib/server/bills/recurring';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import { getTodayIsoDate } from '#lib/utils/date';
import type { Actions, PageServerLoad } from './$types';
import {
	closeCycleSchema,
	confirmEntrySchema,
	createEntrySchema,
	openCycleSchema,
	saveCycleMembersSchema,
	syncRecurringSchema,
	updateEntrySchema
} from './schemas';

/**
 * Resolve an optional `?month=YYYY-MM` query parameter, ignoring invalid values.
 */
function resolveRequestedMonth(url: URL): YearMonth | null {
	const raw = url.searchParams.get('month')?.trim();
	if (!raw) {
		return null;
	}
	try {
		return toYearMonth(raw);
	} catch {
		return null;
	}
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const ctx = requireUserDb(locals);
	const requestedMonth = resolveRequestedMonth(url);

	return {
		...getCycleWorkspace(ctx, requestedMonth),
		todayIso: getTodayIsoDate(),
		currentYearMonth: getCurrentYearMonth()
	};
};

export const actions: Actions = {
	openCycle: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(openCycleSchema, formData);
		if (!parsed.ok) {
			return fail(400, { cycleError: parsed.error });
		}

		const res = openBillCycle(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { cycleError: res.error });
		}

		throw redirect(303, `/bills?month=${res.referenceMonth}`);
	},

	saveCycleMembers: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(saveCycleMembersSchema, formData);
		if (!parsed.ok) {
			return fail(400, { membersError: parsed.error });
		}

		const res = saveCycleMembers(ctx, parsed.data.cycleId, parsed.data.membersJson);
		if (!res.ok) {
			return fail(400, { membersError: res.error });
		}

		return { membersSuccess: 'Rendas e tetos do ciclo atualizados.' };
	},

	createEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(createEntrySchema, formData);

		if (!parsed.ok) {
			return fail(400, { entryError: parsed.error });
		}

		const { participantsJson, installmentCount, firstReferenceMonth, ...fields } = parsed.data;
		if (installmentCount > 1) {
			if (fields.paymentMethodId === null) {
				return fail(400, { entryError: 'Selecione um cartão de crédito para o parcelamento.' });
			}
			const planRes = createInstallmentPlan(ctx, {
				description: fields.description,
				totalAmount: fields.amount,
				installmentCount,
				purchaseDate: fields.date,
				firstReferenceMonth: firstReferenceMonth ?? fields.referenceMonth,
				splitScope: fields.splitScope,
				paymentMethodId: fields.paymentMethodId,
				participants: participantsJson,
				notes: fields.notes
			});
			if (!planRes.ok) {
				return fail(400, { entryError: planRes.error });
			}
			return {
				entrySuccess: `Compra parcelada "${fields.description}" (${installmentCount}x) registrada.`
			};
		}

		const res = createBillEntry(ctx, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		return { entrySuccess: `Lançamento "${fields.description}" registrado.` };
	},

	confirmEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(confirmEntrySchema, formData);
		if (!parsed.ok) {
			return fail(400, { entryError: parsed.error });
		}

		const res = confirmPendingBillEntry(ctx, parsed.data.id, parsed.data.amount);
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		return { entrySuccess: 'Conta confirmada no ciclo.' };
	},

	syncRecurring: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(syncRecurringSchema, formData);
		if (!parsed.ok) {
			return fail(400, { entryError: parsed.error });
		}

		const res = instantiateRecurringBillsForCycle(ctx, parsed.data.referenceMonth);
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		if (res.createdCount === 0) {
			return { entrySuccess: 'Todas as contas fixas ativas já estão neste ciclo.' };
		}
		return {
			entrySuccess: `${res.createdCount} conta(s) fixa(s) adicionada(s) ao ciclo.`
		};
	},

	updateEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(updateEntrySchema, formData);
		if (!parsed.ok) {
			return fail(400, { entryError: parsed.error });
		}

		const { id, participantsJson, ...fields } = parsed.data;
		const res = updateBillEntry(ctx, id, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		return { entrySuccess: `Lançamento "${fields.description}" atualizado.` };
	},

	deleteEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, { entryError: 'ID de lançamento inválido.' });
		}

		const res = deleteBillEntry(ctx, id.data);
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		return { entrySuccess: 'Lançamento removido.' };
	},

	closeCycle: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(closeCycleSchema, formData);
		if (!parsed.ok) {
			return fail(400, { closeError: parsed.error });
		}

		const res = closeBillCycle(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { closeError: res.error });
		}

		throw redirect(303, `/bills/history/${res.referenceMonth}`);
	},

	deleteCycle: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = positiveInt.safeParse(formData.get('cycleId'));
		if (!parsed.success) {
			return fail(400, { deleteCycleError: 'ID de ciclo inválido.' });
		}

		const res = deleteBillCycle(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { deleteCycleError: res.error });
		}

		throw redirect(303, '/bills');
	}
};
