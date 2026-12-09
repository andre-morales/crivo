import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { cancelFutureInstallments, listInstallmentPlans } from '#lib/server/bills/installments';
import { positiveInt } from '#lib/server/forms';
import { toast } from '#lib/server/toast';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	return listInstallmentPlans(ctx);
};

export const actions: Actions = {
	cancelFuture: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = positiveInt.safeParse(formData.get('planId'));
		if (!parsed.success) {
			return fail(400, toast('error', 'ID de parcelamento inválido.'));
		}

		const res = cancelFutureInstallments(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Parcelas em aberto canceladas com sucesso.');
	}
};
