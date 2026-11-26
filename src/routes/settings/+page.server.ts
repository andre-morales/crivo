import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { d, HUNDRED, toStorageString } from '#lib/finance/decimal';
import { getDb } from '#lib/server/db';
import { brokers, INDEX_NAMES, type IndexName, projectionAssumptions } from '#lib/server/db/schema';
import { getIndexSyncStatus } from '#lib/server/bcb/sync';
import { getOptionalString, getTrimmedString } from '#lib/server/forms';
import { getYahooBenchmarkSyncStatus } from '#lib/server/yahoo/benchmarks';
import type { Actions, PageServerLoad } from './$types';

const DEFAULT_ASSUMPTIONS: Record<IndexName, string> = {
	CDI: '0.115',
	SELIC: '0.1175',
	IPCA: '0.045'
};

export const load: PageServerLoad = async () => {
	const db = getDb();

	const brokerList = db.select().from(brokers).orderBy(asc(brokers.name)).all();
	const syncStatus = getIndexSyncStatus(db);
	const yahooSyncStatus = getYahooBenchmarkSyncStatus(db);
	const savedAssumptions = db.select().from(projectionAssumptions).all();
	const byIndex = new Map(savedAssumptions.map((row) => [row.indexName, row]));

	const assumptions = INDEX_NAMES.map((indexName) => {
		const row = byIndex.get(indexName);
		const annualFraction = row?.annualRate ?? DEFAULT_ASSUMPTIONS[indexName];
		const percentDisplay = d(annualFraction).times(HUNDRED).toDecimalPlaces(2).toFixed(2);
		return {
			indexName,
			annualRate: annualFraction,
			percentDisplay,
			isSaved: Boolean(row),
			updatedAt: row?.updatedAt ?? null
		};
	});

	return {
		brokers: brokerList,
		syncStatus,
		yahooSyncStatus,
		assumptions
	};
};

export const actions: Actions = {
	addBroker: async ({ request }) => {
		const formData = await request.formData();
		const name = getTrimmedString(formData, 'name');
		const notes = getOptionalString(formData, 'notes');

		if (!name) {
			return fail(400, { brokerError: 'Informe o nome da corretora.' });
		}

		const db = getDb();
		try {
			db.insert(brokers).values({ name, notes }).run();
		} catch {
			return fail(400, { brokerError: `Corretora "${name}" já cadastrada.` });
		}

		return { brokerSuccess: `Corretora "${name}" adicionada.` };
	},

	deleteBroker: async ({ request }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		if (!Number.isInteger(id) || id <= 0) {
			return fail(400, { brokerError: 'ID de corretora inválido.' });
		}

		const db = getDb();
		db.delete(brokers).where(eq(brokers.id, id)).run();
		return { brokerSuccess: 'Corretora removida.' };
	},

	saveAssumptions: async ({ request }) => {
		const formData = await request.formData();
		const db = getDb();
		const nowIso = new Date().toISOString();

		const parsed: Array<{ indexName: IndexName; annualRate: string }> = [];
		for (const indexName of INDEX_NAMES) {
			const raw = getTrimmedString(formData, indexName).replace(',', '.');
			if (!raw) {
				return fail(400, { assumptionError: `Informe uma taxa válida para ${indexName}.` });
			}
			try {
				const fraction = d(raw).div(HUNDRED);
				if (fraction.isNegative() || fraction.gt(d('5'))) {
					return fail(400, {
						assumptionError: `Taxa fora do intervalo esperado para ${indexName}.`
					});
				}
				parsed.push({ indexName, annualRate: toStorageString(fraction, 6) });
			} catch {
				return fail(400, { assumptionError: `Valor inválido para ${indexName}: "${raw}".` });
			}
		}

		db.transaction((tx) => {
			for (const item of parsed) {
				tx.insert(projectionAssumptions)
					.values({
						indexName: item.indexName,
						annualRate: item.annualRate,
						updatedAt: nowIso
					})
					.onConflictDoUpdate({
						target: projectionAssumptions.indexName,
						set: {
							annualRate: item.annualRate,
							updatedAt: nowIso
						}
					})
					.run();
			}
		});

		return { assumptionSuccess: 'Premissas globais salvas.' };
	}
};
