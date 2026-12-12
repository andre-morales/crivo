/**
 * Self-contained SvelteKit remote query and commands for Renda Fixa import review.
 * Allows any UI component (chat proposal card or standalone modal) to load its own reference
 * context and confirm/dismiss imports without coupling to the hosting route's `load` function.
 */
import { error } from '@sveltejs/kit';
import { command, getRequestEvent, query } from '$app/server';
import { z } from 'zod';
import type { FixedIncomeImportAssetOption } from '#lib/ai/fixed-income-import-diff';
import {
	confirmFixedIncomeImportSchema,
	type FixedIncomeImportSummary
} from '#lib/ai/fixed-income-import-schema';
import {
	type AiChatMessage,
	assertPendingProposalMessage,
	updateMessageProposalStatus
} from '#lib/server/ai/conversations';
import { AiEngineError } from '#lib/server/ai/errors';
import { requireUserDb } from '#lib/server/auth/session';
import type { CrivoDb, UserDb } from '#lib/server/db';
import {
	applyFixedIncomeImport,
	loadFixedIncomeMatchContext
} from '#lib/server/portfolio/import-fixed-income';

/**
 * Reference options needed by Renda Fixa import review components to target existing assets and brokers.
 */
export interface FixedIncomeImportContext {
	existingAssets: FixedIncomeImportAssetOption[];
	brokers: FixedIncomeImportBrokerOption[];
}

/**
 * Minimal broker option displayed in the import broker selector.
 */
export interface FixedIncomeImportBrokerOption {
	id: number;
	name: string;
}

/**
 * Outcome returned after atomically confirming a Renda Fixa import proposal.
 */
export interface ConfirmFixedIncomeImportResult {
	summary: FixedIncomeImportSummary;
	message: AiChatMessage | null;
}

/**
 * Outcome returned after dismissing a pending Renda Fixa import proposal message.
 */
export interface DismissFixedIncomeImportResult {
	message: AiChatMessage;
}

const confirmFixedIncomeCommandSchema = z.object({
	messageId: z.number().int().positive().nullable().optional(),
	proposal: confirmFixedIncomeImportSchema
});

const dismissFixedIncomeCommandSchema = z.object({
	messageId: z.number().int().positive()
});

/**
 * Load the authenticated user's existing Renda Fixa assets and brokers for the import review modal.
 */
export const getFixedIncomeImportContext = query((): FixedIncomeImportContext => {
	const { locals } = getRequestEvent();
	const ctx = requireUserDb(locals);
	const matchContext = loadFixedIncomeMatchContext(ctx);

	return {
		existingAssets: matchContext.existingAssets.map((asset) => {
			const onlyLot = asset.buyLots.length === 1 ? asset.buyLots[0] : null;
			return {
				id: asset.id,
				name: asset.name,
				ticker: asset.ticker,
				rfType: asset.rfType,
				issuer: asset.issuer,
				brokerId: asset.brokerId,
				indexer: asset.indexer,
				ratePercent: asset.ratePercent,
				maturityDate: asset.maturityDate,
				buyLotCount: asset.buyLots.length,
				hasNonBuyTransactions: asset.hasNonBuyTransactions,
				singleBuyDate: onlyLot ? onlyLot.date : null,
				singleBuyAmount: onlyLot ? onlyLot.grossAmount : null,
				valuations: asset.valuations
			};
		}),
		brokers: matchContext.brokers
	};
});

/**
 * Atomically apply a confirmed Renda Fixa import payload and (when tied to a chat message)
 * mark the pending proposal as `CONFIRMED`, refreshing the import context in the same flight.
 */
export const confirmFixedIncomeImport = command(
	confirmFixedIncomeCommandSchema,
	async ({ messageId = null, proposal }): Promise<ConfirmFixedIncomeImportResult> => {
		const { locals } = getRequestEvent();
		const ctx = requireUserDb(locals);

		try {
			const outcome = ctx.db.transaction((tx) => {
				const txCtx: UserDb = { db: tx as unknown as CrivoDb, userId: ctx.userId };
				if (messageId !== null) {
					assertPendingProposalMessage(txCtx, messageId, 'fixed_income_import');
				}
				const summary = applyFixedIncomeImport(txCtx, proposal);
				const message =
					messageId !== null
						? updateMessageProposalStatus(
								txCtx,
								messageId,
								'CONFIRMED',
								{ kind: 'fixed_income_import', data: summary },
								'fixed_income_import'
							)
						: null;
				return { summary, message };
			});

			await getFixedIncomeImportContext().refresh();
			return outcome;
		} catch (err) {
			if (err instanceof AiEngineError) {
				error(err.status, err.message);
			}
			error(500, 'Erro inesperado ao aplicar importação.');
		}
	}
);

/**
 * Transition a tenant-owned pending Renda Fixa import proposal message to `DISMISSED`.
 */
export const dismissFixedIncomeImport = command(
	dismissFixedIncomeCommandSchema,
	({ messageId }): DismissFixedIncomeImportResult => {
		const { locals } = getRequestEvent();
		const ctx = requireUserDb(locals);

		try {
			const message = updateMessageProposalStatus(
				ctx,
				messageId,
				'DISMISSED',
				null,
				'fixed_income_import'
			);
			return { message };
		} catch (err) {
			if (err instanceof AiEngineError) {
				error(err.status, err.message);
			}
			error(500, 'Erro inesperado ao descartar a proposta.');
		}
	}
);
