import { fail, redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { assets, brokers } from '#lib/server/db/schema';
import { positiveInt } from '#lib/server/forms';
import { listAllAssets } from '#lib/server/portfolio/assets';
import { createAssetFromForm } from '#lib/server/portfolio/mutations';
import { getUiState } from '#lib/server/ui-state';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const db = getDb();
	return {
		assets: listAllAssets(db),
		brokers: db.select().from(brokers).orderBy(asc(brokers.name)).all(),
		hiddenColumns: getUiState(db, 'assets.hiddenColumns'),
		sort: getUiState(db, 'assets.sort')
	};
};

export const actions: Actions = {
	createAsset: async ({ request }) => {
		const formData = await request.formData();
		const result = createAssetFromForm(getDb(), formData);
		if (!result.ok) {
			return fail(400, { createError: result.error });
		}
		throw redirect(303, `/assets/${result.data.id}`);
	},

	deleteAsset: async ({ request }) => {
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, { deleteError: 'ID de ativo inválido.' });
		}
		getDb().delete(assets).where(eq(assets.id, id.data)).run();
		return { deleteSuccess: 'Ativo removido.' };
	}
};
