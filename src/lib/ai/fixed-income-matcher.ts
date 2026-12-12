/**
 * Pure deterministic weighted heuristic matcher pairing extracted broker statement rows
 * with existing Renda Fixa portfolio assets for idempotent confirmation-first imports.
 */
import { defaultTaxRegimeForRfType } from '#lib/finance/labels';
import { type IsoDate, toIsoDate } from '#lib/utils/date';
import type {
	BrokerMatchOption,
	ExistingFixedIncomeCandidate,
	ExtractedFixedIncomeRow,
	FixedIncomeImportProposal,
	FixedIncomeStatementExtraction,
	MatchConfidence,
	MatchedFixedIncomeRow
} from '#lib/ai/fixed-income-import-schema';

const HIGH_CONFIDENCE_THRESHOLD = 85;
const MEDIUM_CONFIDENCE_THRESHOLD = 60;

const AMOUNT_TOLERANCE_BRL = 0.05;
const RATE_TOLERANCE_PP = 0.05;

const SCORE_EXACT_TICKER = 45;
const SCORE_MATURITY_MATCH = 20;
const SCORE_BUY_DATE_MATCH = 20;
const SCORE_INVESTED_AMOUNT_MATCH = 20;
const SCORE_SAME_LOT_BONUS = 10;
const SCORE_RF_TYPE_MATCH = 5;
const SCORE_INDEXER_AND_RATE_MATCH = 5;
const PENALTY_CONFLICT = 40;

interface PairEvaluation {
	rowIndex: number;
	assetId: number;
	score: number;
	reasons: string[];
}

/**
 * Match extracted fixed-income statement rows against existing portfolio assets and brokers,
 * using weighted scoring and greedy 1-to-1 assignment to prevent accidental collisions.
 */
export function matchExtractedFixedIncomePositions(
	extraction: FixedIncomeStatementExtraction,
	existingAssets: readonly ExistingFixedIncomeCandidate[],
	brokers: readonly BrokerMatchOption[],
	todayIso: IsoDate
): FixedIncomeImportProposal {
	const assignedByRow = assignBestMatches(extraction.positions, existingAssets);

	const rows: MatchedFixedIncomeRow[] = extraction.positions.map((row, index) => {
		const match = assignedByRow.get(index) ?? null;
		const inferredTaxRegime = defaultTaxRegimeForRfType(row.rfType);
		const taxWarning = checkTaxRegimeConsistency(row, inferredTaxRegime);
		const detectedBrokerName = cleanOptionalText(row.brokerName);
		const suggestedBrokerId = matchBrokerId(detectedBrokerName, brokers);
		const statementDate = row.statementDate ? toIsoDate(row.statementDate) : todayIso;
		const statementDateEstimated = row.statementDate === null;

		return {
			name: row.name.trim(),
			rfType: row.rfType,
			ticker: cleanOptionalText(row.ticker),
			issuer: cleanOptionalText(row.issuer),
			indexer: row.indexer,
			ratePercent: row.ratePercent,
			buyDate: toIsoDate(row.buyDate),
			maturityDate: row.maturityDate ? toIsoDate(row.maturityDate) : null,
			investedAmount: row.investedAmount,
			grossValue: row.grossValue,
			irAmount: row.irAmount,
			netValue: row.netValue,
			marketValue: row.marketValue,
			quantity: row.quantity,
			statementDate,
			statementDateEstimated,
			detectedBrokerName,
			suggestedBrokerId,
			inferredTaxRegime,
			taxWarning,
			suggestedAssetId: match ? match.assetId : null,
			confidence: match ? scoreToConfidence(match.score) : 'NONE',
			matchScore: match ? match.score : 0,
			matchReasons: match ? match.reasons : []
		};
	});

	return {
		skippedNonRfCount: extraction.skippedNonRfCount,
		rows
	};
}

/**
 * Score all `(row, existingAsset)` pairs above the medium-confidence threshold and perform
 * greedy 1-to-1 assignment by descending score so distinct rows do not collide on one asset.
 */
function assignBestMatches(
	rows: readonly ExtractedFixedIncomeRow[],
	existingAssets: readonly ExistingFixedIncomeCandidate[]
): Map<number, PairEvaluation> {
	const candidates: PairEvaluation[] = [];

	for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
		const row = rows[rowIndex];
		for (const asset of existingAssets) {
			const evaluated = evaluateCandidatePair(rowIndex, row, asset);
			if (evaluated.score >= MEDIUM_CONFIDENCE_THRESHOLD) {
				candidates.push(evaluated);
			}
		}
	}

	candidates.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		if (a.rowIndex !== b.rowIndex) return a.rowIndex - b.rowIndex;
		return a.assetId - b.assetId;
	});

	const assignedRows = new Map<number, PairEvaluation>();
	const claimedAssets = new Set<number>();

	for (const candidate of candidates) {
		if (assignedRows.has(candidate.rowIndex) || claimedAssets.has(candidate.assetId)) {
			continue;
		}
		assignedRows.set(candidate.rowIndex, candidate);
		claimedAssets.add(candidate.assetId);
	}

	return assignedRows;
}

/**
 * Compute weighted heuristic score and human-readable pt-BR reasons for a single pair.
 */
function evaluateCandidatePair(
	rowIndex: number,
	row: ExtractedFixedIncomeRow,
	asset: ExistingFixedIncomeCandidate
): PairEvaluation {
	let score = 0;
	const reasons: string[] = [];

	const rowTicker = normalizeCode(row.ticker);
	const assetTicker = normalizeCode(asset.ticker);
	if (rowTicker && assetTicker) {
		if (rowTicker === assetTicker) {
			score += SCORE_EXACT_TICKER;
			reasons.push('Código idêntico');
		} else {
			score -= PENALTY_CONFLICT;
		}
	}

	if (row.maturityDate && asset.maturityDate) {
		if (row.maturityDate === asset.maturityDate) {
			score += SCORE_MATURITY_MATCH;
			reasons.push('Vencimento idêntico');
		} else {
			score -= PENALTY_CONFLICT;
		}
	}

	const sameLotMatch = asset.buyLots.some(
		(lot) =>
			lot.date === row.buyDate &&
			Math.abs(lot.grossAmount - row.investedAmount) <= AMOUNT_TOLERANCE_BRL
	);

	if (sameLotMatch) {
		score += SCORE_BUY_DATE_MATCH + SCORE_INVESTED_AMOUNT_MATCH + SCORE_SAME_LOT_BONUS;
		reasons.push('Data e valor de aplicação idênticos');
	} else {
		const dateMatched = asset.buyLots.some((lot) => lot.date === row.buyDate);
		if (dateMatched) {
			score += SCORE_BUY_DATE_MATCH;
			reasons.push('Data de aplicação idêntica');
		}

		const amountMatched =
			asset.buyLots.some(
				(lot) => Math.abs(lot.grossAmount - row.investedAmount) <= AMOUNT_TOLERANCE_BRL
			) ||
			(asset.totalBuyAmount > 0 &&
				Math.abs(asset.totalBuyAmount - row.investedAmount) <= AMOUNT_TOLERANCE_BRL);
		if (amountMatched) {
			score += SCORE_INVESTED_AMOUNT_MATCH;
			reasons.push('Valor aplicado compatível');
		}
	}

	if (asset.rfType && asset.rfType === row.rfType) {
		score += SCORE_RF_TYPE_MATCH;
		reasons.push(`Tipo ${row.rfType}`);
	}

	// Safety check: ignore null or zero extracted rates so omitted statement rates neither crash
	// numeric comparison nor falsely award a rate-match bonus against existing assets.
	if (
		asset.indexer === row.indexer &&
		asset.ratePercent !== null &&
		row.ratePercent !== null &&
		row.ratePercent > 0 &&
		Math.abs(asset.ratePercent - row.ratePercent) <= RATE_TOLERANCE_PP
	) {
		score += SCORE_INDEXER_AND_RATE_MATCH;
		reasons.push('Indexador e taxa compatíveis');
	}

	return {
		rowIndex,
		assetId: asset.id,
		score,
		reasons
	};
}

/**
 * Convert a numeric match score into a discrete confidence tier.
 */
function scoreToConfidence(score: number): MatchConfidence {
	if (score >= HIGH_CONFIDENCE_THRESHOLD) {
		return 'HIGH';
	}
	if (score >= MEDIUM_CONFIDENCE_THRESHOLD) {
		return 'MEDIUM';
	}
	return 'NONE';
}

/**
 * Match a detected broker string against user brokers via accent-insensitive normalization.
 */
function matchBrokerId(
	detectedBrokerName: string | null,
	brokers: readonly BrokerMatchOption[]
): number | null {
	const needle = normalizeLabel(detectedBrokerName);
	if (!needle) return null;

	let substringMatch: number | null = null;
	for (const broker of brokers) {
		const normalized = normalizeLabel(broker.name);
		if (!normalized) continue;
		if (normalized === needle) {
			return broker.id;
		}
		if (substringMatch === null && (normalized.includes(needle) || needle.includes(normalized))) {
			substringMatch = broker.id;
		}
	}

	return substringMatch;
}

/**
 * Cross-check extracted IR against the default tax regime implied by `rfType`.
 */
function checkTaxRegimeConsistency(
	row: ExtractedFixedIncomeRow,
	inferredTaxRegime: ReturnType<typeof defaultTaxRegimeForRfType>
): string | null {
	if (row.irAmount === null) {
		return null;
	}
	if (inferredTaxRegime === 'EXEMPT' && row.irAmount > 0) {
		return `Título ${row.rfType} normalmente é isento, mas o extrato informa IR > R$ 0,00.`;
	}
	if (
		inferredTaxRegime === 'REGRESSIVE_RF' &&
		row.irAmount === 0 &&
		row.grossValue !== null &&
		row.grossValue > row.investedAmount + AMOUNT_TOLERANCE_BRL
	) {
		return `Título ${row.rfType} tem rendimento bruto positivo com IR zerado no extrato — verifique o regime tributário.`;
	}
	return null;
}

/**
 * Normalize an asset code/ticker for exact comparison (uppercase alphanumeric only).
 */
function normalizeCode(raw: string | null | undefined): string {
	if (!raw) return '';
	return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Normalize a free-text label (lowercase, stripped diacritics, collapsed spaces).
 */
function normalizeLabel(raw: string | null | undefined): string {
	if (!raw) return '';
	return raw
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Trim optional text and collapse blank strings to `null`.
 */
function cleanOptionalText(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : null;
}
