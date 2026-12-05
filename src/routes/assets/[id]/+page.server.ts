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
			backHref: '/assets',
			backLabel: 'Voltar para Ativos'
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
			return fail(400, { onlineSyncError: 'Opção de sincronização inválida.' });
		}
		if (enabled === null) {
			if (!setAssetOnlineSyncEnabled(ctx, assetId, false)) {
				return fail(404, {
					onlineSyncError: 'Ativo não encontrado ou incompatível com cotação online.'
				});
			}
			return {};
		}

		const hadCachedQuotes = getAssetOnlineSyncStatus(ctx, assetId).count > 0;
		if (!setAssetOnlineSyncEnabled(ctx, assetId, true)) {
			return fail(404, {
				onlineSyncError: 'Ativo não encontrado ou incompatível com cotação online.'
			});
		}
		const result = await syncAssetOnlineQuotes(ctx, assetId);
		if (!result.ok) {
			if (!hadCachedQuotes) {
				setAssetOnlineSyncEnabled(ctx, assetId, false);
			}
			return fail(400, {
				onlineSyncError: result.error ?? 'Falha ao sincronizar cotações online.'
			});
		}
		return {
			onlineSyncSuccess: `Cotações sincronizadas até ${isoToBrDate(result.toDate)}.`
		};
	},

	addTransaction: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createTransactionFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { txError: result.error });
		}
		return { txSuccess: 'Lançamento registrado.' };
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
		return { txEditSuccess: 'Lançamento atualizado.' };
	},

	deleteTransaction: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const txId = positiveInt.safeParse(formData.get('id'));
		if (!txId.success) {
			return fail(400, { txError: 'ID de lançamento inválido.' });
		}
		if (!deleteTransaction(ctx, txId.data, assetId)) {
			return fail(404, { txError: 'Lançamento não encontrado.' });
		}
		return { txSuccess: 'Lançamento removido.' };
	},

	addValuation: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = createMarketValuationFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { valError: result.error });
		}
		return { valSuccess: 'Cotação / marcação registrada.' };
	},

	deleteValuation: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const valId = positiveInt.safeParse(formData.get('id'));
		if (!valId.success) {
			return fail(400, { valError: 'ID de marcação inválido.' });
		}
		if (!deleteMarketValuation(ctx, valId.data, assetId)) {
			return fail(404, { valError: 'Marcação não encontrada.' });
		}
		return { valSuccess: 'Marcação removida.' };
	},

	updateAsset: async ({ locals, params, request }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		const formData = await request.formData();
		const result = updateAssetFromForm(ctx, assetId, formData);
		if (!result.ok) {
			return fail(400, { editError: result.error });
		}
		return { editSuccess: 'Ativo atualizado.' };
	},

	deleteAsset: async ({ locals, params }) => {
		const ctx = requireUserDb(locals);
		const assetId = parseAssetIdParam(params.id);
		if (!deleteAsset(ctx, assetId)) {
			throw error(404, 'Ativo não encontrado.');
		}
		throw redirect(303, '/assets');
	}
};
