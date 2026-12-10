import { fail } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { positiveInt } from '#lib/server/forms';
import { listAssetOptions, listGlobalTransactions } from '#lib/server/portfolio/assets';
import {
	createTransactionFromForm,
	deleteTransaction,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { toast } from '#lib/server/toast';
import { getTodayIsoDate } from '#lib/utils/date';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	return {
		assets: listAssetOptions(ctx),
		transactions: listGlobalTransactions(ctx),
		todayIso: getTodayIsoDate()
	};
};

export const actions: Actions = {
	addTransaction: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const assetId = positiveInt.safeParse(formData.get('assetId'));
		if (!assetId.success) {
			return fail(400, { txError: 'Selecione um ativo válido.' });
		}
		const result = createTransactionFromForm(ctx, assetId.data, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return toast('success', 'Lançamento registrado.');
	},

	updateTransaction: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const assetId = positiveInt.safeParse(formData.get('assetId'));
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!assetId.success || !txId.success) {
			return fail(400, { txEditError: 'ID de lançamento ou ativo inválido.' });
		}
		const result = updateTransactionFromForm(ctx, assetId.data, txId.data, formData);
		if (!result.ok) {
			return fail(400, { txEditError: result.error });
		}
		return toast('success', 'Lançamento atualizado.');
	},

	deleteTransaction: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, toast('error', 'ID de lançamento inválido.'));
		}
		if (!deleteTransaction(ctx, txId.data)) {
			return fail(404, toast('error', 'Lançamento não encontrado.'));
		}
		return toast('success', 'Lançamento removido.');
	}
};
