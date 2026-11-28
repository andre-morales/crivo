import { and, eq } from 'drizzle-orm';
import { replayLotFifoLedger } from '#lib/finance/ledger/lot-fifo';
import { replayWeightedAverageLedger } from '#lib/finance/ledger/weighted-average';
import type { CrivoDb } from '#lib/server/db';
import {
	type AssetClass,
	assets,
	fixedIncomeTerms,
	marketValuations,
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
	db: CrivoDb,
	formData: FormData
): MutationResult<{ id: number; name: string; assetClass: AssetClass }> {
	try {
		const assetClass = parseAssetClassForm(formData);

		if (assetClass === 'RENDA_FIXA') {
			const res = createFixedIncomeAssetFromForm(db, formData);
			if (!res.ok) return res;
			return { ok: true, data: { ...res.data, assetClass: 'RENDA_FIXA' } };
		}

		const parsed = parseNonRfAssetForm(assetClass, formData);
		const inserted = db
			.insert(assets)
			.values({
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
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const existing = db
			.select({ id: assets.id, assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!existing) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		if (existing.assetClass === 'RENDA_FIXA') {
			return updateFixedIncomeAssetFromForm(db, assetId, formData);
		}

		const parsed = parseNonRfAssetForm(existing.assetClass, formData);
		db.update(assets)
			.set({
				name: parsed.name,
				ticker: parsed.ticker,
				brokerId: parsed.brokerId,
				taxRegime: parsed.taxRegime,
				issuer: parsed.issuer,
				notes: parsed.notes
			})
			.where(eq(assets.id, assetId))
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
 * Validate and insert a new Renda Fixa asset along with its fixed_income_terms row.
 */
export function createFixedIncomeAssetFromForm(
	db: CrivoDb,
	formData: FormData
): MutationResult<{ id: number; name: string }> {
	try {
		const parsed = parseFixedIncomeAssetForm(formData);

		const createdId = db.transaction((tx) => {
			const inserted = tx
				.insert(assets)
				.values({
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
					rate: parsed.rateStorage,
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
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const parsed = parseFixedIncomeAssetForm(formData);

		db.transaction((tx) => {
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
				.where(eq(assets.id, assetId))
				.run();

			tx.update(fixedIncomeTerms)
				.set({
					indexer: parsed.indexer,
					rate: parsed.rateStorage,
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
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = db
			.select({ assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const candidate = parseTransactionForm(assetId, assetRow.assetClass, formData);
		const existingTxs = db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, assetId))
			.all();

		dryRunLedger(assetRow.assetClass, [
			...existingTxs,
			{ id: Number.MAX_SAFE_INTEGER, ...candidate }
		]);

		db.insert(transactions).values(candidate).run();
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
	db: CrivoDb,
	assetId: number,
	txId: number,
	formData: FormData
): MutationResult {
	try {
		const assetRow = db
			.select({ assetClass: assets.assetClass })
			.from(assets)
			.where(eq(assets.id, assetId))
			.get();
		if (!assetRow) {
			return { ok: false, error: 'Ativo não encontrado.' };
		}

		const existingTxs = db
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

		db.update(transactions)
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
 * Validate and record a manual market quote / PU valuation snapshot for an asset.
 */
export function createMarketValuationFromForm(
	db: CrivoDb,
	assetId: number,
	formData: FormData
): MutationResult {
	try {
		const parsed = parseMarketValuationForm(formData);

		db.insert(marketValuations)
			.values({
				assetId,
				date: parsed.date,
				unitPrice: parsed.unitPrice,
				source: 'MANUAL',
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
