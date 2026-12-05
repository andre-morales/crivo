import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import {
	createBillMember,
	createPaymentMethod,
	deleteBillMember,
	deletePaymentMethod,
	listBillMembers,
	listPaymentMethods,
	setBillMemberActive,
	setPaymentMethodActive,
	updateBillMember,
	updatePaymentMethod
} from '#lib/server/bills/settings';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import type { Actions, PageServerLoad } from './$types';
import {
	memberFormSchema,
	paymentMethodFormSchema,
	toggleActiveFormSchema,
	updateMemberFormSchema,
	updatePaymentMethodFormSchema
} from './schemas';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);

	return {
		members: listBillMembers(ctx),
		paymentMethods: listPaymentMethods(ctx)
	};
};

export const actions: Actions = {
	addMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(memberFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { memberError: parsed.error });
		}

		const res = createBillMember(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { memberError: res.error });
		}

		return { memberSuccess: `Membro "${parsed.data.name}" adicionado.` };
	},

	updateMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(updateMemberFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { memberError: parsed.error });
		}

		const { id, ...fields } = parsed.data;
		const res = updateBillMember(ctx, id, fields);
		if (!res.ok) {
			return fail(400, { memberError: res.error });
		}

		return { memberSuccess: `Membro "${fields.name}" atualizado.` };
	},

	toggleMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(toggleActiveFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { memberError: 'Dados inválidos para atualizar membro.' });
		}

		if (!setBillMemberActive(ctx, parsed.data.id, parsed.data.active)) {
			return fail(404, { memberError: 'Membro não encontrado.' });
		}

		return {
			memberSuccess: parsed.data.active ? 'Membro reativado.' : 'Membro desativado.'
		};
	},

	deleteMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, { memberError: 'ID de membro inválido.' });
		}

		const res = deleteBillMember(ctx, id.data);
		if (!res.ok) {
			return fail(400, { memberError: res.error });
		}

		return { memberSuccess: 'Membro removido.' };
	},

	addPaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(paymentMethodFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { paymentError: parsed.error });
		}

		const res = createPaymentMethod(ctx, parsed.data);
		if (!res.ok) {
			return fail(400, { paymentError: res.error });
		}

		return { paymentSuccess: `Meio de pagamento "${parsed.data.name}" adicionado.` };
	},

	updatePaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(updatePaymentMethodFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { paymentError: parsed.error });
		}

		const { id, ...fields } = parsed.data;
		const res = updatePaymentMethod(ctx, id, fields);
		if (!res.ok) {
			return fail(400, { paymentError: res.error });
		}

		return { paymentSuccess: `Meio de pagamento "${fields.name}" atualizado.` };
	},

	togglePaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(toggleActiveFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { paymentError: 'Dados inválidos para atualizar meio de pagamento.' });
		}

		if (!setPaymentMethodActive(ctx, parsed.data.id, parsed.data.active)) {
			return fail(404, { paymentError: 'Meio de pagamento não encontrado.' });
		}

		return {
			paymentSuccess: parsed.data.active
				? 'Meio de pagamento reativado.'
				: 'Meio de pagamento desativado.'
		};
	},

	deletePaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, { paymentError: 'ID de meio de pagamento inválido.' });
		}

		const res = deletePaymentMethod(ctx, id.data);
		if (!res.ok) {
			return fail(400, { paymentError: res.error });
		}

		return { paymentSuccess: 'Meio de pagamento removido.' };
	}
};
