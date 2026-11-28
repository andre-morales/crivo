import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { assets, brokers, marketValuations, transactions } from '#lib/server/db/schema';
import { positiveInt } from '#lib/server/forms';
import { getAssetDetail } from '#lib/server/portfolio/assets';
import {
	createMarketValuationFromForm,
	createTransactionFromForm,
	updateAssetFromForm,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { getTodayIsoDate, parseIsoDate } from '#lib/utils/date';
import type { Actions, PageServerLoad } from './$types';

/**
 * Parse and validate a positive numeric route param ID.
 */
function parseAssetIdParam(rawId: string): number {
	const id = Number(rawId);
	if (!Number.isInteger(id) || id <= 0) {
		throw error(404, 'Ativo não encontrado.');
	}
	return id;
}

/**
 * Parse an optional ?name=YYYY-MM-DD query parameter, returning null if absent or invalid.
 */
function parseOptionalIsoParam(url: URL, name: string): string | null {
	const raw = url.searchParams.get(name)?.trim();
	if (!raw) return null;
	try {
		parseIsoDate(raw);
		return raw;
	} catch {
		return null;
	}
}

export const load: PageServerLoad = async ({ params, url }) => {
	const assetId = parseAssetIdParam(params.id);
	const asOfParam = parseOptionalIsoParam(url, 'asOf');
	const asOfDate = asOfParam ?? getTodayIsoDate();
	const projectToDate = parseOptionalIsoParam(url, 'projectTo');
	const db = getDb();

	const detail = getAssetDetail(db, assetId, asOfDate, projectToDate);
	if (!detail) {
		throw error(404, 'Ativo não encontrado.');
	}

	const brokerList = db.select().from(brokers).orderBy(asc(brokers.name)).all();

	return {
		...detail,
		asOfDate,
		hasCustomAsOf: asOfParam !== null,
		todayIso: getTodayIsoDate(),
		brokers: brokerList
	};
};

export const actions: Actions = {
	addTransaction: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createTransactionFromForm(getDb(), assetId, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return { txSuccess: 'Lançamento registrado.' };
	},

	updateTransaction: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, { txEditError: 'ID de lançamento inválido.' });
		}
		const result = updateTransactionFromForm(getDb(), assetId, txId.data, formData);
		if (!result.ok) {
			return fail(400, { txEditError: result.error });
		}
		return { txEditSuccess: 'Lançamento atualizado.' };
	},

	deleteTransaction: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, { txError: 'ID de lançamento inválido.' });
		}
		getDb()
			.delete(transactions)
			.where(and(eq(transactions.id, txId.data), eq(transactions.assetId, assetId)))
			.run();
		return { txSuccess: 'Lançamento removido.' };
	},

	addValuation: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createMarketValuationFromForm(getDb(), assetId, formData);
		if (!result.ok) {
			return fail(400, { valError: result.error });
		}
		return { valSuccess: 'Cotação / marcação registrada.' };
	},

	deleteValuation: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const valId = positiveInt.safeParse(formData.get('id'));
		if (!valId.success) {
			return fail(400, { valError: 'ID de marcação inválido.' });
		}
		getDb()
			.delete(marketValuations)
			.where(and(eq(marketValuations.id, valId.data), eq(marketValuations.assetId, assetId)))
			.run();
		return { valSuccess: 'Marcação removida.' };
	},

	updateAsset: async ({ params, request }) => {
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = updateAssetFromForm(getDb(), assetId, formData);
		if (!result.ok) {
			return fail(400, { editError: result.error });
		}
		return { editSuccess: 'Ativo atualizado.' };
	},

	deleteAsset: async ({ params }) => {
		const assetId = parseAssetIdParam(params.id);
		getDb().delete(assets).where(eq(assets.id, assetId)).run();
		throw redirect(303, '/assets');
	}
};
