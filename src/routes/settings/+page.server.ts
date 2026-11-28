import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { d, HUNDRED } from '#lib/finance/decimal';
import { getDb } from '#lib/server/db';
import { brokers, INDEX_NAMES, type IndexName, projectionAssumptions } from '#lib/server/db/schema';
import { getIndexSyncStatus } from '#lib/server/bcb/sync';
import { positiveInt, safeParseFormSchema } from '#lib/server/forms';
import { getYahooBenchmarkSyncStatus } from '#lib/server/yahoo/benchmarks';
import type { Actions, PageServerLoad } from './$types';
import { assumptionsFormSchema, brokerFormSchema } from './schemas';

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
		const parsed = safeParseFormSchema(brokerFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { brokerError: parsed.error });
		}

		const db = getDb();
		try {
			db.insert(brokers).values(parsed.data).run();
		} catch {
			return fail(400, { brokerError: `Corretora "${parsed.data.name}" já cadastrada.` });
		}

		return { brokerSuccess: `Corretora "${parsed.data.name}" adicionada.` };
	},

	deleteBroker: async ({ request }) => {
		const formData = await request.formData();
		const id = positiveInt.safeParse(formData.get('id'));
		if (!id.success) {
			return fail(400, { brokerError: 'ID de corretora inválido.' });
		}

		const db = getDb();
		db.delete(brokers).where(eq(brokers.id, id.data)).run();
		return { brokerSuccess: 'Corretora removida.' };
	},

	saveAssumptions: async ({ request }) => {
		const formData = await request.formData();
		const parsed = safeParseFormSchema(assumptionsFormSchema, formData);
		if (!parsed.ok) {
			return fail(400, { assumptionError: parsed.error });
		}

		const db = getDb();
		const nowIso = new Date().toISOString();

		db.transaction((tx) => {
			for (const indexName of INDEX_NAMES) {
				const annualRate = parsed.data[indexName];
				tx.insert(projectionAssumptions)
					.values({
						indexName,
						annualRate,
						updatedAt: nowIso
					})
					.onConflictDoUpdate({
						target: projectionAssumptions.indexName,
						set: {
							annualRate,
							updatedAt: nowIso
						}
					})
					.run();
			}
		});

		return { assumptionSuccess: 'Premissas globais salvas.' };
	}
};
