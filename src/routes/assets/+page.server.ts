import { fail, redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { assets, brokers } from '#lib/server/db/schema';
import { getPositiveInt } from '#lib/server/forms';
import { listFixedIncomeAssets } from '#lib/server/portfolio/fixed-income';
import { createFixedIncomeAssetFromForm } from '#lib/server/portfolio/mutations';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const db = getDb();
	return {
		assets: listFixedIncomeAssets(db),
		brokers: db.select().from(brokers).orderBy(asc(brokers.name)).all()
	};
};

export const actions: Actions = {
	createAsset: async ({ request }) => {
		const formData = await request.formData();
		const result = createFixedIncomeAssetFromForm(getDb(), formData);
		if (!result.ok) {
			return fail(400, { createError: result.error });
		}
		throw redirect(303, `/assets/${result.data.id}`);
	},

	deleteAsset: async ({ request }) => {
		const formData = await request.formData();
		const id = getPositiveInt(formData, 'id');
		if (!id) {
			return fail(400, { deleteError: 'ID de ativo inválido.' });
		}
		getDb().delete(assets).where(eq(assets.id, id)).run();
		return { deleteSuccess: 'Ativo removido.' };
	}
};
