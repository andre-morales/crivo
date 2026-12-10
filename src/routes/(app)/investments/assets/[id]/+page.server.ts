import { error, fail, redirect } from '@sveltejs/kit';
import { requireUserDb } from '#lib/server/auth/session';
import { positiveInt } from '#lib/server/forms';
import { getAssetDetail } from '#lib/server/portfolio/assets';
import {
	createMarketValuationFromForm,
	createTransactionFromForm,
	deleteAsset,
	deleteMarketValuation,
	deleteTransaction,
	updateAssetFromForm,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { listBrokers } from '#lib/server/portfolio/settings';
import {
	getAssetOnlineSyncStatus,
	setAssetOnlineSyncEnabled,
	syncAssetOnlineQuotes
} from '#lib/server/quotes/sync';
import { setFlashToast, toast } from '#lib/server/toast';
import { getTodayIsoDate, type IsoDate, isoToBrDate, toIsoDate } from '#lib/utils/date';
import type { ContextualTopbar } from '#lib/utils/navigation';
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
function parseOptionalIsoParam(url: URL, name: string): IsoDate | null {
	const raw = url.searchParams.get(name)?.trim();
	if (!raw) return null;
	try {
		return toIsoDate(raw);
	} catch {
		return null;
	}
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const assetId = parseAssetIdParam(params.id);
	const asOfParam = parseOptionalIsoParam(url, 'asOf');
	const asOfDate = asOfParam ?? getTodayIsoDate();
	const projectToDate = parseOptionalIsoParam(url, 'projectTo');
	const ctx = requireUserDb(locals);

	const detail = getAssetDetail(ctx, assetId, asOfDate, projectToDate);
	if (!detail) {
		throw error(404, 'Ativo não encontrado.');
	}

	return {
		...detail,
		topbar: {
			title: 'Detalhes do ativo',
			backHref: '/investments/assets'
		} satisfies ContextualTopbar,
		asOfDate,
		hasCustomAsOf: asOfParam !== null,
		todayIso: getTodayIsoDate(),
		brokers: listBrokers(ctx),
		onlineSyncStatus: getAssetOnlineSyncStatus(ctx, assetId)
	};
};

export const actions: Actions = {
	setOnlineSync: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const enabled = (await request.formData()).get('enabled');
		if (enabled !== null && enabled !== 'true') {
			return fail(400, toast('error', 'Opção de sincronização inválida.'));
		}
		if (enabled === null) {
			if (!setAssetOnlineSyncEnabled(ctx, assetId, false)) {
				return fail(
					404,
					toast('error', 'Ativo não encontrado ou incompatível com cotação online.')
				);
			}
			return {};
		}

		const hadCachedQuotes = getAssetOnlineSyncStatus(ctx, assetId).count > 0;
		if (!setAssetOnlineSyncEnabled(ctx, assetId, true)) {
			return fail(404, toast('error', 'Ativo não encontrado ou incompatível com cotação online.'));
		}
		const result = await syncAssetOnlineQuotes(ctx, assetId);
		if (!result.ok) {
			if (!hadCachedQuotes) {
				setAssetOnlineSyncEnabled(ctx, assetId, false);
			}
			return fail(400, toast('error', result.error ?? 'Falha ao sincronizar cotações online.'));
		}
		return toast('success', `Cotações sincronizadas até ${isoToBrDate(result.toDate)}.`);
	},

	addTransaction: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createTransactionFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return toast('success', 'Lançamento registrado.');
	},

	updateTransaction: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, { txEditError: 'ID de lançamento inválido.' });
		}
		const result = updateTransactionFromForm(ctx, assetId, txId.data, formData);
		if (!result.ok) {
			return fail(400, { txEditError: result.error });
		}
		return toast('success', 'Lançamento atualizado.');
	},

	deleteTransaction: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, toast('error', 'ID de lançamento inválido.'));
		}
		if (!deleteTransaction(ctx, txId.data, assetId)) {
			return fail(404, toast('error', 'Lançamento não encontrado.'));
		}
		return toast('success', 'Lançamento removido.');
	},

	addValuation: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createMarketValuationFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { valError: result.error });
		}
		return toast('success', 'Cotação / marcação registrada.');
	},

	deleteValuation: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const valId = positiveInt.safeParse(formData.get('id'));
		if (!valId.success) {
			return fail(400, toast('error', 'ID de marcação inválido.'));
		}
		if (!deleteMarketValuation(ctx, valId.data, assetId)) {
			return fail(404, toast('error', 'Marcação não encontrada.'));
		}
		return toast('success', 'Marcação removida.');
	},

	updateAsset: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = updateAssetFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { editError: result.error });
		}
		return toast('success', 'Ativo atualizado.');
	},

	deleteAsset: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		if (!deleteAsset(ctx, assetId)) {
			throw error(404, 'Ativo não encontrado.');
		}
		setFlashToast('success', 'Ativo removido.');
		throw redirect(303, '/investments/assets');
	}
};
