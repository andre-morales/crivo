import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { toggleActiveSchema } from '#lib/server/bills/schemas';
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
import { toast } from '#lib/server/toast';
import type { Actions, PageServerLoad } from './$types';
import {
	memberFormSchema,
	paymentMethodFormSchema,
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

		return toast('success', `Membro "${parsed.data.name}" adicionado.`);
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

		return toast('success', `Membro "${fields.name}" atualizado.`);
	},

	toggleMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(toggleActiveSchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', 'Dados inválidos para atualizar membro.'));
		}

		if (!setBillMemberActive(ctx, parsed.data.id, parsed.data.active)) {
			return fail(404, toast('error', 'Membro não encontrado.'));
		}

		return toast('success', parsed.data.active ? 'Membro reativado.' : 'Membro desativado.');
	},

	deleteMember: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, toast('error', 'ID de membro inválido.'));
		}

		const res = deleteBillMember(ctx, id.data);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Membro removido.');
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

		return toast('success', `Meio de pagamento "${parsed.data.name}" adicionado.`);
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

		return toast('success', `Meio de pagamento "${fields.name}" atualizado.`);
	},

	togglePaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(toggleActiveSchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', 'Dados inválidos para atualizar meio de pagamento.'));
		}

		if (!setPaymentMethodActive(ctx, parsed.data.id, parsed.data.active)) {
			return fail(404, toast('error', 'Meio de pagamento não encontrado.'));
		}

		return toast(
			'success',
			parsed.data.active ? 'Meio de pagamento reativado.' : 'Meio de pagamento desativado.'
		);
	},

	deletePaymentMethod: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, toast('error', 'ID de meio de pagamento inválido.'));
		}

		const res = deletePaymentMethod(ctx, id.data);
		if (!res.ok) {
			return fail(400, toast('error', res.error));
		}

		return toast('success', 'Meio de pagamento removido.');
	}
};
