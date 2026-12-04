/**
 * Tenant-scoped form-driven CRUD and ledger dry-run validation for portfolio entities.
 */
import { and, eq } from 'drizzle-orm';
import { replayLotFifoLedger } from '#lib/finance/assets/ledger/lot-fifo';
import { replayWeightedAverageLedger } from '#lib/finance/assets/ledger/weighted-average';
import type { AssetClass } from '#lib/finance/interfaces';
import type { UserDb } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	manualValuations,
	transactions
} from '#lib/server/db/schema';
import {
	parseAssetClassForm,
	parseFixedIncomeAssetForm,
	parseNonRfAssetForm
} from '#lib/server/portfolio/schemas/assets';
import { parseTransactionForm } from '#lib/server/portfolio/schemas/transactions';
import { parseMarketValuationForm } from '#lib/server/portfolio/schemas/valuations';

export type MutationResult<T = undefined> =
	({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

/**
 * Validate and insert a new portfolio asset (Renda Fixa, FII, ETF, Fundo, or Ação).
 */
export function createAssetFromForm(
	ctx: UserDb,
	formData: FormData
): MutationResult<{ id: number; name: string; assetClass: AssetClass }> {
	try {
		const assetClass = parseAssetClassForm(formData);

		if (assetClass === 'RENDA_FIXA') {
			const res = createFixedIncomeAssetFromForm(ctx, formData);
			if (!res.ok) return res;
			return { ok: true, data: { ...res.data, assetClass: 'RENDA_FIXA' } };
		}

		const parsed = parseNonRfAssetForm(assetClass, formData);
		assertBrokerOwned(ctx, parsed.brokerId);

		const inserted = ctx.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: parsed.name,
				ticker: parsed.ticker,
				brokerId: parsed.brokerId,
				assetClass,
				rfType: null,
				taxRegime: parsed.taxRegime,
				issuer: parsed.issuer,
				notes: parsed.notes
			})
			.returning({ id: assets.id })
			.get();

		return { ok: true, data: { id: inserted.id, name: parsed.name, assetClass } };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao criar ativo.'
		};
	}
}

/**
 * Validate and update an existing portfolio asset in place, preserving its assetClass
 * and all associated transactions and market valuations.
 */
export function updateAssetFromForm(
	ctx: UserDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const existing = ctx.db
			.select({ id: assets.id, assetClass: assets.assetClass })
			.from(assets)
			.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
			.get();
		if (!existing) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		if (existing.assetClass === 'RENDA_FIXA') {
			return updateFixedIncomeAssetFromForm(ctx, assetId, formData);
		}

		const parsed = parseNonRfAssetForm(existing.assetClass, formData);
		assertBrokerOwned(ctx, parsed.brokerId);

		ctx.db
			.update(assets)
			.set({
				name: parsed.name,
				ticker: parsed.ticker,
				brokerId: parsed.brokerId,
				taxRegime: parsed.taxRegime,
				issuer: parsed.issuer,
				notes: parsed.notes
			})
			.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar ativo.'
		};
	}
}

/**
 * Delete an asset owned by the current user, cascading to terms, transactions, and valuations.
 */
export function deleteAsset(ctx: UserDb, assetId: number): boolean {
	const result = ctx.db
		.delete(assets)
		.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
		.run();
	return result.changes > 0;
}

/**
 * Validate and insert a new Renda Fixa asset along with its fixed_income_terms row.
 */
export function createFixedIncomeAssetFromForm(
	ctx: UserDb,
	formData: FormData
): MutationResult<{ id: number; name: string }> {
	try {
		const parsed = parseFixedIncomeAssetForm(formData);
		assertBrokerOwned(ctx, parsed.brokerId);

		const createdId = ctx.db.transaction((tx) => {
			const inserted = tx
				.insert(assets)
				.values({
					userId: ctx.userId,
					name: parsed.name,
					ticker: parsed.ticker,
					brokerId: parsed.brokerId,
					assetClass: 'RENDA_FIXA',
					rfType: parsed.rfType,
					taxRegime: parsed.taxRegime,
					issuer: parsed.issuer,
					notes: parsed.notes
				})
				.returning({ id: assets.id })
				.get();

			tx.insert(fixedIncomeTerms)
				.values({
					assetId: inserted.id,
					indexer: parsed.indexer,
					rate: parsed.rate,
					indexLagMonths: parsed.indexLagMonths,
					anniversaryDay: parsed.anniversaryDay,
					issueDate: parsed.issueDate,
					maturityDate: parsed.maturityDate
				})
				.run();

			return inserted.id;
		});

		return { ok: true, data: { id: createdId, name: parsed.name } };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao criar ativo.'
		};
	}
}

/**
 * Validate and update an existing Renda Fixa asset and its fixed_income_terms in place,
 * preserving all associated transactions and market valuations.
 */
export function updateFixedIncomeAssetFromForm(
	ctx: UserDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const existing = assertAssetOwned(ctx, assetId);
		if (!existing) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const parsed = parseFixedIncomeAssetForm(formData);
		assertBrokerOwned(ctx, parsed.brokerId);

		ctx.db.transaction((tx) => {
			tx.update(assets)
				.set({
					name: parsed.name,
					ticker: parsed.ticker,
					brokerId: parsed.brokerId,
					rfType: parsed.rfType,
					taxRegime: parsed.taxRegime,
					issuer: parsed.issuer,
					notes: parsed.notes
				})
				.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
				.run();

			tx.update(fixedIncomeTerms)
				.set({
					indexer: parsed.indexer,
					rate: parsed.rate,
					indexLagMonths: parsed.indexLagMonths,
					anniversaryDay: parsed.anniversaryDay,
					issueDate: parsed.issueDate,
					maturityDate: parsed.maturityDate
				})
				.where(eq(fixedIncomeTerms.assetId, assetId))
				.run();
		});

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar ativo.'
		};
	}
}

/**
 * Validate a ledger transaction for any asset class (dry-running FIFO or Weighted Average
 * replay to prevent oversells/out-of-order errors) and insert it into `transactions`.
 */
export function createTransactionFromForm(
	ctx: UserDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = assertAssetOwned(ctx, assetId);
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const candidate = parseTransactionForm(assetId, assetRow.assetClass, formData);
		const existingTxs = ctx.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();

		dryRunLedger(assetRow.assetClass, [
			...existingTxs,
			{ id: Number.MAX_SAFE_INTEGER, ...candidate }
		]);

		ctx.db.insert(transactions).values(candidate).run();
		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao registrar lançamento.'
		};
	}
}

/**
 * Validate and update an existing transaction in place for any asset class,
 * dry-running the asset's full ledger first so edits cannot introduce invalid oversells.
 */
export function updateTransactionFromForm(
	ctx: UserDb,
	assetId: number,
	txId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = assertAssetOwned(ctx, assetId);
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const existingTxs = ctx.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();
		if (!existingTxs.some((tx) => tx.id === txId)) {
			return { ok: false, error: 'Lançamento não encontrado.' };
		}

		const candidate = parseTransactionForm(assetId, assetRow.assetClass, formData);
		const proposedLedger = existingTxs.map((tx) =>
			tx.id === txId ? { id: txId, ...candidate } : tx
		);
		dryRunLedger(assetRow.assetClass, proposedLedger);

		ctx.db
			.update(transactions)
			.set({
				type: candidate.type,
				date: candidate.date,
				quantity: candidate.quantity,
				unitPrice: candidate.unitPrice,
				grossAmount: candidate.grossAmount,
				taxAmount: candidate.taxAmount,
				feeAmount: candidate.feeAmount,
				contractedRate: candidate.contractedRate,
				splitRatio: candidate.splitRatio,
				notes: candidate.notes
			})
			.where(and(eq(transactions.id, txId), eq(transactions.assetId, assetId)))
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao atualizar lançamento.'
		};
	}
}

/**
 * Delete a transaction owned by the current user (optionally scoped to `assetId`).
 */
export function deleteTransaction(ctx: UserDb, txId: number, assetId?: number): boolean {
	const condition =
		assetId !== undefined
			? and(
					eq(transactions.id, txId),
					eq(transactions.assetId, assetId),
					eq(assets.userId, ctx.userId)
				)
			: and(eq(transactions.id, txId), eq(assets.userId, ctx.userId));

	const owned = ctx.db
		.select({ id: transactions.id })
		.from(transactions)
		.innerJoin(assets, eq(transactions.assetId, assets.id))
		.where(condition)
		.get();
	if (!owned) return false;

	const result = ctx.db.delete(transactions).where(eq(transactions.id, owned.id)).run();
	return result.changes > 0;
}

/**
 * Validate and record a manual market quote / PU valuation snapshot for an owned asset.
 */
export function createMarketValuationFromForm(
	ctx: UserDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = assertAssetOwned(ctx, assetId);
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const parsed = parseMarketValuationForm(formData);

		ctx.db
			.insert(manualValuations)
			.values({
				assetId,
				date: parsed.date,
				unitPrice: parsed.unitPrice,
				notes: parsed.notes
			})
			.run();

		return { ok: true };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'Erro ao registrar marcação a mercado.'
		};
	}
}

/**
 * Delete a market valuation snapshot owned by the current user for the given asset.
 */
export function deleteMarketValuation(ctx: UserDb, valuationId: number, assetId: number): boolean {
	const owned = ctx.db
		.select({ id: manualValuations.id })
		.from(manualValuations)
		.innerJoin(assets, eq(manualValuations.assetId, assets.id))
		.where(
			and(
				eq(manualValuations.id, valuationId),
				eq(manualValuations.assetId, assetId),
				eq(assets.userId, ctx.userId)
			)
		)
		.get();
	if (!owned) return false;

	const result = ctx.db.delete(manualValuations).where(eq(manualValuations.id, owned.id)).run();
	return result.changes > 0;
}

/**
 * Verify that an asset belongs to the current user and return its assetClass.
 */
function assertAssetOwned(ctx: UserDb, assetId: number): { assetClass: AssetClass } | null {
	return (
		ctx.db
			.select({ assetClass: assets.assetClass })
			.from(assets)
			.where(and(eq(assets.id, assetId), eq(assets.userId, ctx.userId)))
			.get() ?? null
	);
}

/**
 * Verify that a non-null brokerId belongs to the current user before linking it to an asset.
 */
function assertBrokerOwned(ctx: UserDb, brokerId: number | null): void {
	if (brokerId === null) return;
	const row = ctx.db
		.select({ id: brokers.id })
		.from(brokers)
		.where(and(eq(brokers.id, brokerId), eq(brokers.userId, ctx.userId)))
		.get();
	if (!row) {
		throw new Error('Corretora não encontrada.');
	}
}

/**
 * Dry-run the appropriate ledger accounting replay for an asset class.
 */
function dryRunLedger(
	assetClass: AssetClass,
	txList: Parameters<typeof replayLotFifoLedger>[0]
): void {
	if (assetClass === 'RENDA_FIXA' || assetClass === 'FUNDO') {
		replayLotFifoLedger(txList);
	} else {
		replayWeightedAverageLedger(txList);
	}
}
