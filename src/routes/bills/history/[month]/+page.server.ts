import { error, fail, redirect } from '@sveltejs/kit';
import { toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { requireUserDb } from '#lib/server/auth/session';
import { deleteBillCycleByMonth } from '#lib/server/bills/cycles';
import { getClosedCycleAudit } from '#lib/server/bills/history';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const ctx = requireUserDb(locals);
	let month: YearMonth;
	try {
		month = toYearMonth(params.month);
	} catch {
		throw error(404, 'Mês inválido.');
	}

	const snapshot = getClosedCycleAudit(ctx, month);
	if (!snapshot) {
		throw error(404, 'Fechamento não encontrado.');
	}

	return {
		snapshot
	};
};

export const actions: Actions = {
	deleteCycle: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		let month: YearMonth;
		try {
			month = toYearMonth(params.month);
		} catch {
			return fail(400, { error: 'Mês de referência inválido.' });
		}

		const res = deleteBillCycleByMonth(ctx, month);
		if (!res.ok) {
			return fail(400, { error: res.error });
		}

		throw redirect(303, '/bills/history');
	}
};
