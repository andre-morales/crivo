import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { assets, brokers, transactions } from '#lib/server/db/schema';
import { getPositiveInt } from '#lib/server/forms';
import { getTodayIsoDate } from '#lib/utils/date';
import { listGlobalTransactions } from '#lib/server/portfolio/fixed-income';
import {
	createRfTransactionFromForm,
	updateRfTransactionFromForm
} from '#lib/server/portfolio/mutations';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const db = getDb();
	const assetList = db
		.select({ id: assets.id, name: assets.name })
		.from(assets)
		.where(eq(assets.assetClass, 'RENDA_FIXA'))
		.orderBy(asc(assets.name))
		.all();
	const brokerList = db.select().from(brokers).orderBy(asc(brokers.name)).all();

	return {
		assets: assetList,
		brokers: brokerList,
		transactions: listGlobalTransactions(db),
		todayIso: getTodayIsoDate()
	};
};

export const actions: Actions = {
	addTransaction: async ({ request }) => {
		const formData = await request.formData();
		const assetId = getPositiveInt(formData, 'assetId');
		if (!assetId) {
			return fail(400, { txError: 'Selecione um ativo válido.' });
		}
		const result = createRfTransactionFromForm(getDb(), assetId, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return { txSuccess: 'Lançamento registrado.' };
	},

	updateTransaction: async ({ request }) => {
		const formData = await request.formData();
		const assetId = getPositiveInt(formData, 'assetId');
		const txId = getPositiveInt(formData, 'id');
		if (!assetId || !txId) {
			return fail(400, { txEditError: 'ID de lançamento ou ativo inválido.' });
		}
		const result = updateRfTransactionFromForm(getDb(), assetId, txId, formData);
		if (!result.ok) {
			return fail(400, { txEditError: result.error });
		}
		return { txEditSuccess: 'Lançamento atualizado.' };
	},

	deleteTransaction: async ({ request }) => {
		const formData = await request.formData();
		const txId = getPositiveInt(formData, 'id');
		if (!txId) {
			return fail(400, { txError: 'ID de lançamento inválido.' });
		}
		getDb().delete(transactions).where(eq(transactions.id, txId)).run();
		return { txSuccess: 'Lançamento removido.' };
	}
};
