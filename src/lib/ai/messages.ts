/**
 * Generic AI chat message contracts: attachments, proposal lifecycle statuses, and
 * discriminated envelopes for interactive proposals or rich inline widgets.
 *
 * Future proposal/widget kinds (e.g. bill splits, variable-income imports, inline charts)
 * add a variant here without coupling `conversations.ts` to any single domain.
 */
import type {
	FixedIncomeImportProposal,
	FixedIncomeImportSummary
} from '#lib/ai/fixed-income-import-schema';

/**
 * Discriminated union of all structured proposals or rich interactive payloads
 * that can be attached to an assistant message.
 */
export type AiMessageProposal = FixedIncomeImportMessageProposal | UnknownAiMessageProposal;

/**
 * Discriminator tag identifying the domain/renderer of an `AiMessageProposal`.
 */
export type AiMessageProposalKind = AiMessageProposal['kind'];

/**
 * Staged Renda Fixa import proposal envelope attached to an assistant message.
 */
export interface FixedIncomeImportMessageProposal {
	kind: 'fixed_income_import';
	data: FixedIncomeImportProposal;
}

/**
 * Forward-compatible fallback envelope for persisted proposal payloads whose kind
 * is unrecognized by the current runtime.
 */
export interface UnknownAiMessageProposal {
	kind: 'unknown';
	data: unknown;
}

/**
 * Discriminated union of persisted outcome payloads recorded once a proposal is confirmed.
 */
export type AiMessageProposalResult =
	FixedIncomeImportMessageProposalResult | UnknownAiMessageProposalResult;

/**
 * Outcome envelope stored after confirming a Renda Fixa import proposal.
 */
export interface FixedIncomeImportMessageProposalResult {
	kind: 'fixed_income_import';
	data: FixedIncomeImportSummary;
}

/**
 * Forward-compatible fallback outcome envelope for unrecognized proposal result kinds.
 */
export interface UnknownAiMessageProposalResult {
	kind: 'unknown';
	data: unknown;
}

/**
 * Lifecycle state of an actionable proposal attached to an assistant message.
 */
export const AI_PROPOSAL_STATUSES = ['PENDING', 'CONFIRMED', 'DISMISSED'] as const;
export type AiProposalStatus = (typeof AI_PROPOSAL_STATUSES)[number];

/**
 * Persisted metadata for a file attachment sent in a chat turn (raw bytes are not stored).
 */
export interface AiMessageAttachment {
	filename: string;
	mimeType: string;
	sizeBytes: number;
}
