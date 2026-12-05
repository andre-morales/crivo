import { error, fail, redirect } from '@sveltejs/kit';
import { toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { requireUserDb } from '#lib/server/auth/session';
import {
	deleteBillCycleByMonth,
	getCycleWorkspace,
	listBillCycles,
	saveCycleMembers
} from '#lib/server/bills/cycles';
import {
	confirmPendingBillEntry,
	createBillEntry,
	deleteBillEntry,
	updateBillEntry
} from '#lib/server/bills/entries';
import { closeBillCycle, getClosedCycleAudit } from '#lib/server/bills/history';
import { createInstallmentPlan } from '#lib/server/bills/installments';
import { instantiateRecurringBillsForCycle } from '#lib/server/bills/recurring';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import { getTodayIsoDate } from '#lib/utils/date';
import type { ContextualTopbar } from '#lib/utils/navigation';
import {
	closeCycleSchema,
	confirmEntrySchema,
	createEntrySchema,
	saveCycleMembersSchema,
	syncRecurringSchema,
	updateEntrySchema
} from '../../schemas';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const ctx = requireUserDb(locals);
	let month: YearMonth;
	try {
		month = toYearMonth(params.month);
	} catch {
		throw error(404, 'Mês inválido.');
	}

	const cycles = listBillCycles(ctx);
	const cycle = cycles.find((item) => item.referenceMonth === month);
	if (!cycle) {
		throw error(404, 'Ciclo não encontrado.');
	}

	if (cycle.status === 'CLOSED') {
		const snapshot = getClosedCycleAudit(ctx, month);
		if (!snapshot) {
			throw error(404, 'Auditoria do fechamento não encontrada.');
		}
		return {
			mode: 'CLOSED' as const,
			topbar: {
				title: 'Auditoria do fechamento',
				backHref: '/bills',
				backLabel: 'Voltar para Dashboard'
			} satisfies ContextualTopbar,
			cycles,
			cycle,
			snapshot
		};
	}

	const workspace = getCycleWorkspace(ctx, month);
	return {
		mode: 'OPEN' as const,
		topbar: {
			title: 'Detalhes do rateio',
			backHref: '/bills',
			backLabel: 'Voltar para Dashboard'
		} satisfies ContextualTopbar,
		cycles,
		cycle,
		workspace,
		todayIso: getTodayIsoDate()
	};
};

export const actions: Actions = {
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

		throw redirect(303, `/bills/month/${res.referenceMonth}`);
	},

	deleteCycle: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		let month: YearMonth;
		try {
			month = toYearMonth(params.month);
		} catch {
			return fail(400, { deleteCycleError: 'Mês de referência inválido.' });
		}

		const res = deleteBillCycleByMonth(ctx, month);
		if (!res.ok) {
			return fail(400, { deleteCycleError: res.error });
		}

		throw redirect(303, '/bills');
	}
};
