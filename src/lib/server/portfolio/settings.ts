/**
 * Tenant-scoped CRUD for user portfolio settings: brokers and projection assumptions.
 */
import type Decimal from 'decimal.js';
import { and, asc, eq } from 'drizzle-orm';
import { d, HUNDRED } from '#lib/finance/decimal';
import { INDEX_NAMES, type IndexName } from '#lib/finance/interfaces';
import type { UserDb } from '#lib/server/db';
import { brokers, projectionAssumptions } from '#lib/server/db/schema';
import type { MutationResult } from '#lib/server/portfolio/mutations';

export const DEFAULT_PROJECTION_ASSUMPTIONS: Record<IndexName, Decimal> = {
	CDI: d('0.115'),
	SELIC: d('0.1175'),
	IPCA: d('0.045')
};

export interface BrokerSummary {
	id: number;
	name: string;
	notes: string | null;
}

export interface ProjectionAssumptionRow {
	indexName: IndexName;
	annualRate: Decimal;
	percentDisplay: string;
	isSaved: boolean;
	updatedAt: string | null;
}

/**
 * List all brokers belonging to the current user ordered alphabetically by name.
 */
export function listBrokers(ctx: UserDb): BrokerSummary[] {
	return ctx.db
		.select({
			id: brokers.id,
			name: brokers.name,
			notes: brokers.notes
		})
		.from(brokers)
		.where(eq(brokers.userId, ctx.userId))
		.orderBy(asc(brokers.name))
		.all();
}

/**
 * Create a new broker for the current user, rejecting duplicate names within their account.
 */
export function createBroker(
	ctx: UserDb,
	data: { name: string; notes: string | null }
): MutationResult {
	try {
		ctx.db
			.insert(brokers)
			.values({
				userId: ctx.userId,
				name: data.name,
				notes: data.notes
			})
			.run();
		return { ok: true };
	} catch {
		return { ok: false, error: `Corretora "${data.name}" já cadastrada.` };
	}
}

/**
 * Delete a broker owned by the current user, returning whether a row was removed.
 */
export function deleteBroker(ctx: UserDb, brokerId: number): boolean {
	const result = ctx.db
		.delete(brokers)
		.where(and(eq(brokers.id, brokerId), eq(brokers.userId, ctx.userId)))
		.run();
	return result.changes > 0;
}

/**
 * List all macro projection assumptions for the current user, falling back to defaults.
 */
export function listProjectionAssumptions(ctx: UserDb): ProjectionAssumptionRow[] {
	const savedRows = ctx.db
		.select()
		.from(projectionAssumptions)
		.where(eq(projectionAssumptions.userId, ctx.userId))
		.all();
	const byIndex = new Map(savedRows.map((row) => [row.indexName, row]));

	return INDEX_NAMES.map((indexName) => {
		const row = byIndex.get(indexName);
		const annualFraction = row?.annualRate ?? DEFAULT_PROJECTION_ASSUMPTIONS[indexName];
		const percentDisplay = annualFraction.times(HUNDRED).toDecimalPlaces(2).toFixed(2);
		return {
			indexName,
			annualRate: annualFraction,
			percentDisplay,
			isSaved: Boolean(row),
			updatedAt: row?.updatedAt ?? null
		};
	});
}

/**
 * Upsert all macro projection assumptions for the current user in a single transaction.
 */
export function saveProjectionAssumptions(ctx: UserDb, rates: Record<IndexName, Decimal>): void {
	const nowIso = new Date().toISOString();

	ctx.db.transaction((tx) => {
		for (const indexName of INDEX_NAMES) {
			const annualRate = rates[indexName];
			tx.insert(projectionAssumptions)
				.values({
					userId: ctx.userId,
					indexName,
					annualRate,
					updatedAt: nowIso
				})
				.onConflictDoUpdate({
					target: [projectionAssumptions.userId, projectionAssumptions.indexName],
					set: {
						annualRate,
						updatedAt: nowIso
					}
				})
				.run();
		}
	});
}
