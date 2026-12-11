import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import {
	createRecurringTemplate,
	deleteRecurringTemplate,
	listRecurringTemplates,
	toggleRecurringTemplateActive,
	updateRecurringTemplate
} from '#lib/server/bills/recurring';
import { toggleActiveSchema } from '#lib/server/bills/schemas';
import { listBillMembers, listPaymentMethods } from '#lib/server/bills/settings';
import { safeParseFormSchema } from '#lib/server/forms';
import { toast } from '#lib/server/toast';
import type { Actions, PageServerLoad } from './$types';
import { createTemplateSchema, deleteTemplateSchema, updateTemplateSchema } from './schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	const allMembers = listBillMembers(ctx);
	const activeMembers = allMembers.filter((member) => member.active);
	const allPaymentMethods = listPaymentMethods(ctx);
	const paymentMethods = allPaymentMethods.filter((method) => method.active);
	const templates = listRecurringTemplates(ctx);

	return {
		templates,
		activeMembers,
		allMembers,
		paymentMethods,
		allPaymentMethods
	};
};

export const actions: Actions = {
	createTemplate: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(createTemplateSchema, formData);
		if (!parsed.ok) {
			return fail(400, { formError: parsed.error, actionKind: 'create' as const });
		}

		const { participantsJson, ...fields } = parsed.data;
		const res = createRecurringTemplate(ctx, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { formError: res.error, actionKind: 'create' as const });
		}

		return toast('success', `Conta fixa "${fields.name}" cadastrada.`);
	},

	updateTemplate: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(updateTemplateSchema, formData);
		if (!parsed.ok) {
			return fail(400, { formError: parsed.error, actionKind: 'edit' as const });
		}

		const { id, participantsJson, ...fields } = parsed.data;
		const res = updateRecurringTemplate(ctx, id, { ...fields, participants: participantsJson });
		if (!res.ok) {
			return fail(400, { formError: res.error, actionKind: 'edit' as const });
		}

		return toast('success', `Conta fixa "${fields.name}" atualizada.`);
	},

	toggleTemplate: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(toggleActiveSchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', parsed.error));
		}

		const res = toggleRecurringTemplateActive(ctx, parsed.data.id, parsed.data.active);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', parsed.data.active ? 'Conta fixa ativada.' : 'Conta fixa desativada.');
	},

	deleteTemplate: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(deleteTemplateSchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', parsed.error));
		}

		const res = deleteRecurringTemplate(ctx, parsed.data.id);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Conta fixa removida.');
	}
};
