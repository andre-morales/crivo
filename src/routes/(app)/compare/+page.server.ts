import { fail } from '@sveltejs/kit';
import { toAvailableBenchmarkId } from '#lib/finance/benchmarks';
import { requireUserDb } from '#lib/server/auth/session';
import { safeParseFormSchema } from '#lib/server/forms';
import { getPortfolioComparison } from '#lib/server/portfolio/compare';
import { createMarketBenchmark, deleteMarketBenchmark } from '#lib/server/quotes/benchmarks';
import { toast } from '#lib/server/toast';
import { getUiState, setUiState } from '#lib/server/ui-state';
import { parseAssetFilterParams } from '#lib/utils/asset-filter';
import { marketBenchmarkSymbolSchema } from './schemas';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const ctx = requireUserDb(locals);
	const filter = parseAssetFilterParams(url.searchParams);
	return {
		...getPortfolioComparison(ctx, filter),
		enabledBenchmarks: getUiState(ctx, 'compare.benchmarks')
	};
};

export const actions: Actions = {
	addBenchmark: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(marketBenchmarkSymbolSchema, formData);
		if (!parsed.ok) {
			return fail(400, { addError: parsed.error });
		}

		const result = await createMarketBenchmark(ctx, parsed.data.symbol);
		if (!result.ok) {
			return fail(400, { addError: result.error });
		}

		const current = getUiState(ctx, 'compare.benchmarks');
		const addedId = toAvailableBenchmarkId(result.symbol);
		if (!current.includes(addedId)) {
			setUiState(ctx, 'compare.benchmarks', [...current, addedId]);
		}

		return toast(
			'success',
			`Benchmark ${result.symbol} adicionado (${result.syncResult.insertedOrUpdated} pregões sincronizados).`
		);
	},

	deleteBenchmark: async ({ locals, request }) => {
		const ctx = requireUserDb(locals);
		const formData = await request.formData();
		const parsed = safeParseFormSchema(marketBenchmarkSymbolSchema, formData);
		if (!parsed.ok) {
			return fail(400, toast('error', parsed.error));
		}

		const deleted = deleteMarketBenchmark(ctx, parsed.data.symbol);
		if (!deleted) {
			return fail(404, toast('error', 'Benchmark não encontrado.'));
		}

		const current = getUiState(ctx, 'compare.benchmarks');
		const next = current.filter((id) => id !== parsed.data.symbol);
		if (next.length !== current.length) {
			setUiState(ctx, 'compare.benchmarks', next);
		}

		return toast('success', `Benchmark ${parsed.data.symbol} removido.`);
	}
};
