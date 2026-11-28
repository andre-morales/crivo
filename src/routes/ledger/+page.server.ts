import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { assets, transactions } from '#lib/server/db/schema';
import { positiveInt } from '#lib/server/forms';
import { listGlobalTransactions } from '#lib/server/portfolio/assets';
import {
	createTransactionFromForm,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { getTodayIsoDate } from '#lib/utils/date';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const db = getDb();
	const assetList = db
		.select({ id: assets.id, name: assets.name, assetClass: assets.assetClass })
		.from(assets)
		.orderBy(asc(assets.name))
		.all();

	return {
		assets: assetList,
		transactions: listGlobalTransactions(db),
		todayIso: getTodayIsoDate()
	};
};

export const actions: Actions = {
	addTransaction: async ({ request }) => {
		const formData = await request.formData();
		const assetId = positiveInt.safeParse(formData.get('assetId'));
		if (!assetId.success) {
			return fail(400, { txError: 'Selecione um ativo válido.' });
		}
		const result = createTransactionFromForm(getDb(), assetId.data, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return { txSuccess: 'Lançamento registrado.' };
	},

	updateTransaction: async ({ request }) => {
		const formData = await request.formData();
		const assetId = positiveInt.safeParse(formData.get('assetId'));
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!assetId.success || !txId.success) {
			return fail(400, { txEditError: 'ID de lançamento ou ativo inválido.' });
		}
		const result = updateTransactionFromForm(getDb(), assetId.data, txId.data, formData);
		if (!result.ok) {
			return fail(400, { txEditError: result.error });
		}
		return { txEditSuccess: 'Lançamento atualizado.' };
	},

	deleteTransaction: async ({ request }) => {
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, { txError: 'ID de lançamento inválido.' });
		}
		getDb().delete(transactions).where(eq(transactions.id, txId.data)).run();
		return { txSuccess: 'Lançamento removido.' };
	}
};
