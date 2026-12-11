import { error, fail, redirect } from '@sveltejs/kit';
import type { UserDb } from '#lib/server/db';
import { formatYearMonth, toYearMonth, type YearMonth } from '#lib/bills/year-month';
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
import {
	closeBillCycle,
	CURRENT_REPORT_VERSION,
	getClosedCycleReportMeta,
	regenerateClosedCycleReport
} from '#lib/server/bills/history';
import {
	createInstallmentPlan,
	instantiateInstallmentsForCycle
} from '#lib/server/bills/installments';
import { instantiateRecurringBillsForCycle } from '#lib/server/bills/recurring';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import { setFlashToast, toast } from '#lib/server/toast';
import { getTodayIsoDate } from '#lib/utils/date';
import type { ContextualTopbar } from '#lib/utils/navigation';
import {
	closeCycleSchema,
	confirmEntrySchema,
	createEntrySchema,
	saveCycleMembersSchema,
	syncCycleMonthSchema,
	updateEntrySchema
} from '../../schemas';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const ctx = requireUserDb(locals);
	const month = parseMonthParam(params.month);
	if (!month) {
		throw error(404, 'Mês inválido.');
	}

	const cycles = listBillCycles(ctx);
	const cycle = cycles.find((item) => item.referenceMonth === month);
	if (!cycle) {
		throw error(404, 'Ciclo não encontrado.');
	}

	const workspace = getCycleWorkspace(ctx, month);
	const report = cycle.status === 'CLOSED' ? getClosedCycleReportMeta(ctx, month) : null;

	return {
		topbar: {
			title: cycle.status === 'CLOSED' ? 'Detalhes do fechamento' : 'Detalhes do rateio',
			backHref: '/bills'
		} satisfies ContextualTopbar,
		cycles,
		cycle,
		workspace,
		report,
		currentReportVersion: CURRENT_REPORT_VERSION,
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

		return toast('success', 'Rendas e tetos do ciclo atualizados.');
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
			const planRes = createInstallmentPlan(ctx, {
				description: fields.description,
				totalAmount: fields.amount,
				installmentCount,
				purchaseDate: fields.date,
				firstReferenceMonth: firstReferenceMonth ?? fields.referenceMonth,
				splitScope: fields.splitScope,
				paymentMethodId: fields.paymentMethodId,
				paidByMemberId: fields.paidByMemberId,
				participants: participantsJson,
				notes: fields.notes
			});
			if (!planRes.ok) {
				return fail(400, { entryError: planRes.error });
			}
			return toast(
				'success',
				`Compra parcelada "${fields.description}" (${installmentCount}x) registrada.`
			);
		}

		const res = createBillEntry(ctx, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { entryError: res.error });
		}

		return toast('success', `Lançamento "${fields.description}" registrado.`);
	},

	confirmEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(confirmEntrySchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', parsed.error));
		}

		const res = confirmPendingBillEntry(ctx, parsed.data.id, parsed.data.amount);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Conta confirmada no ciclo.');
	},

	syncRecurring: async ({ locals, request }) =>
		syncCycleItems(
			locals,
			request,
			instantiateRecurringBillsForCycle,
			'Todas as contas fixas ativas já estão neste ciclo.',
			(count) => `${count} conta(s) fixa(s) adicionada(s) ao ciclo.`
		),

	syncInstallments: async ({ locals, request }) =>
		syncCycleItems(
			locals,
			request,
			instantiateInstallmentsForCycle,
			'Todas as parcelas ativas já estão neste ciclo.',
			(count) => `${count} parcela(s) adicionada(s) ao ciclo.`
		),

	updateEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(updateEntrySchema, formData);
		if (!parsed.ok) {
			return fail(400, { editEntryError: parsed.error });
		}

		const { id, participantsJson, ...fields } = parsed.data;
		const res = updateBillEntry(ctx, id, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { editEntryError: res.error });
		}

		return toast('success', `Lançamento "${fields.description}" atualizado.`);
	},

	deleteEntry: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, toast('error', 'ID de lançamento inválido.'));
		}

		const res = deleteBillEntry(ctx, id.data);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Lançamento removido.');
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

		setFlashToast('success', `Ciclo ${formatYearMonth(res.referenceMonth)} fechado.`);
		throw redirect(303, `/bills/month/${res.referenceMonth}`);
	},

	updateReport: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		const month = parseMonthParam(params.month);
		if (!month) {
			return fail(400, toast('error', 'Mês de referência inválido.'));
		}

		const res = regenerateClosedCycleReport(ctx, month);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', `Relatório atualizado para a versão v${res.reportVersion}.`);
	},

	deleteCycle: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		const month = parseMonthParam(params.month);
		if (!month) {
			return fail(400, toast('error', 'Mês de referência inválido.'));
		}

		const res = deleteBillCycleByMonth(ctx, month);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		setFlashToast('success', `Ciclo ${formatYearMonth(month)} excluído.`);
		throw redirect(303, '/bills');
	}
};

/**
 * Parse and validate a `YYYY-MM` route parameter, returning `null` when malformed.
 */
function parseMonthParam(raw: string): YearMonth | null {
	try {
		return toYearMonth(raw);
	} catch {
		return null;
	}
}

/**
 * Validate a cycle sync form submission and run a recurring/installment instantiator.
 */
async function syncCycleItems(
	locals: App.Locals,
	request: Request,
	instantiate: (
		ctx: UserDb,
		referenceMonth: YearMonth
	) => { ok: true; createdCount: number } | { ok: false; error: string },
	emptyMessage: string,
	createdMessage: (count: number) => string
) {
	const ctx = requireUserDb(locals);
	const formData = await request.formData();
	const parsed = safeParseFormSchema(syncCycleMonthSchema, formData);
	if (!parsed.ok) {
		return fail(400, toast('error', parsed.error));
	}

	const res = instantiate(ctx, parsed.data.referenceMonth);
	if (!res.ok) {
		return fail(400, toast('error', res.error));
	}

	return toast(
		res.createdCount === 0 ? 'info' : 'success',
		res.createdCount === 0 ? emptyMessage : createdMessage(res.createdCount)
	);
}
