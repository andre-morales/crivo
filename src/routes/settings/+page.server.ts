import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { getIndexSyncStatus } from '#lib/server/bcb/sync';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import {
	createBroker,
	deleteBroker,
	listBrokers,
	listProjectionAssumptions,
	saveProjectionAssumptions
} from '#lib/server/portfolio/settings';
import { getMarketSyncStatuses } from '#lib/server/quotes/sync';
import { toast } from '#lib/server/toast';
import type { Actions, PageServerLoad } from './$types';
import { assumptionsFormSchema, brokerFormSchema } from './schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);

	return {
		brokers: listBrokers(ctx),
		syncStatus: getIndexSyncStatus(ctx.db),
		marketSyncStatus: getMarketSyncStatuses(ctx),
		assumptions: listProjectionAssumptions(ctx)
	};
};

export const actions: Actions = {
	addBroker: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(brokerFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { brokerError: parsed.error });
		}

		const res = createBroker(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { brokerError: res.error });
		}

		return toast('success', `Corretora "${parsed.data.name}" adicionada.`);
	},

	deleteBroker: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, toast('error', 'ID de corretora inválido.'));
		}

		if (!deleteBroker(ctx, id.data)) {
			return fail(404, toast('error', 'Corretora não encontrada.'));
		}
		return toast('success', 'Corretora removida.');
	},

	saveAssumptions: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(assumptionsFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { assumptionError: parsed.error });
		}

		saveProjectionAssumptions(ctx, parsed.data);
		return toast('success', 'Premissas globais atualizadas.');
	}
};
