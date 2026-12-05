import { fail, redirect } from '@sveltejs/kit';
import { getCurrentYearMonth } from '#lib/bills/year-month';
import { requireUserDb } from '#lib/server/auth/session';
import { deleteBillCycle, openBillCycle } from '#lib/server/bills/cycles';
import { listBillCycleOverviews } from '#lib/server/bills/history';
import { listBillMembers } from '#lib/server/bills/settings';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import type { Actions, PageServerLoad } from './$types';
import { openCycleSchema } from './schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	return {
		cycles: listBillCycleOverviews(ctx),
		hasActiveMembers: listBillMembers(ctx).some((member) => member.active),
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

		throw redirect(303, `/bills/month/${res.referenceMonth}`);
	},

	deleteCycle: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = positiveInt.safeParse(formData.get('cycleId'));
		if (!parsed.success) {
			return fail(400, { error: 'ID de ciclo inválido.' });
		}

		const res = deleteBillCycle(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { error: res.error });
		}

		return { success: 'Ciclo excluído com sucesso.' };
	}
};
