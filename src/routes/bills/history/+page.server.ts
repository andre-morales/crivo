import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { deleteBillCycle } from '#lib/server/bills/cycles';
import { listClosedCycles } from '#lib/server/bills/history';
import { positiveInt } from '#lib/server/forms';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	return {
		cycles: listClosedCycles(ctx)
	};
};

export const actions: Actions = {
	deleteCycle: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = positiveInt.safeParse(formData.get('cycleId'));
		if (!parsed.success) {
			return fail(400, { error: 'ID de fechamento inválido.' });
		}

		const res = deleteBillCycle(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { error: res.error });
		}

		return { success: 'Fechamento excluído com sucesso.' };
	}
};
