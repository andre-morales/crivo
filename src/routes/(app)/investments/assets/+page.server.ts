import { fail, redirect } from '@sveltejs/kit';
import { getAiStatus } from '#lib/server/ai/client';
import { requireUserDb } from '#lib/server/auth/session';
import { positiveInt } from '#lib/server/forms';
import { listAllAssets } from '#lib/server/portfolio/assets';
import { createAssetFromForm, deleteAsset } from '#lib/server/portfolio/mutations';
import { listBrokers } from '#lib/server/portfolio/settings';
import { setFlashToast, toast } from '#lib/server/toast';
import { getUiState } from '#lib/server/ui-state';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = requireUserDb(locals);
	return {
		assets: listAllAssets(ctx),
		brokers: listBrokers(ctx),
		aiStatus: getAiStatus(ctx),
		hiddenColumns: getUiState(ctx, 'assets.hiddenColumns'),
		sort: getUiState(ctx, 'assets.sort')
	};
};

export const actions: Actions = {
	createAsset: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const result = createAssetFromForm(ctx, formData);
		if (!result.ok) {
			return fail(400, { createError: result.error });
		}
		setFlashToast('success', `Ativo "${result.data.name}" cadastrado.`);
		throw redirect(303, `/investments/assets/${result.data.id}`);
	},

	deleteAsset: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, toast('error', 'ID de ativo inválido.'));
		}
		if (!deleteAsset(ctx, id.data)) {
			return fail(404, toast('error', 'Ativo não encontrado.'));
		}
		return toast('success', 'Ativo removido.');
	}
};
