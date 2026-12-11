/**
 * Pure Renda Fixa import diff, triage classification, dirty detection, and confirm payload builder.
 * Kept free of Svelte/DB imports so it can be unit-tested directly and shared cleanly by the UI.
 */
import {
	type ConfirmFixedIncomeImportInput,
	confirmFixedIncomeImportSchema,
	type ExistingManualValuationSnapshot,
	type FixedIncomeImportProposal,
	type MatchConfidence,
	type MatchedFixedIncomeRow
} from '#lib/ai/fixed-income-import-schema';
import type { RfType } from '#lib/finance/interfaces';
import { INDEXER_LABELS, RF_TYPE_LABELS, type SupportedCurveIndexer } from '#lib/finance/labels';
import { isIsoDate, type IsoDate, isoToBrDate } from '#lib/utils/date';
import { d, formatBRL, formatNumberBR } from '#lib/utils/decimal';

/** Sentinel target selector value indicating a row will create a new Renda Fixa asset. */
export const NEW_TARGET_VALUE = 'NEW';

/** Canonical ordered list of editable/diffable Renda Fixa import fields. */
export const IMPORT_FIELD_KEYS = [
	'name',
	'rfType',
	'ticker',
	'issuer',
	'indexer',
	'ratePercent',
	'buyDate',
	'maturityDate',
	'investedAmount',
	'marketValue'
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELD_KEYS)[number];

/** User-facing pt-BR labels for each Renda Fixa import field. */
export const IMPORT_FIELD_LABELS: Record<ImportFieldKey, string> = {
	name: 'Nome',
	rfType: 'Tipo',
	ticker: 'Código',
	issuer: 'Emissor',
	indexer: 'Indexador',
	ratePercent: 'Taxa (%)',
	buyDate: 'Aplicação',
	maturityDate: 'Vencimento',
	investedAmount: 'Aplicado (R$)',
	marketValue: 'Mercado (R$)'
};

export type FieldEditPolicy =
	'updatable' | 'blank-fill' | 'locked-populated' | 'locked-lot-history' | 'new';

export type FieldActiveSource = 'keep' | 'ai' | 'custom';
export type RfRowClassification = 'new' | 'updates' | 'unchanged';
export type RfTriageTab = 'all' | RfRowClassification;

/**
 * Full existing Renda Fixa asset snapshot returned by the server context RPC and consumed by
 * both the target combobox and the per-asset diff engine.
 */
export interface FixedIncomeImportAssetOption {
	id: number;
	name: string;
	ticker: string | null;
	rfType: RfType | null;
	issuer: string | null;
	brokerId: number | null;
	indexer: SupportedCurveIndexer | null;
	ratePercent: number | null;
	maturityDate: IsoDate | null;
	buyLotCount: number;
	hasNonBuyTransactions: boolean;
	singleBuyDate: IsoDate | null;
	singleBuyAmount: number | null;
	valuations: ExistingManualValuationSnapshot[];
}

/**
 * Editable draft state for a single extracted Renda Fixa statement position.
 */
export interface ImportRowDraft {
	index: number;
	targetValue: string;
	suggestedAssetId: number | null;
	confidence: MatchConfidence;
	matchReasons: string[];
	source: MatchedFixedIncomeRow;
	values: Record<ImportFieldKey, string>;
}

/**
 * Complete header + row draft state for an open Renda Fixa import review session.
 */
export interface ImportDraftState {
	statementDate: string;
	selectedBrokerId: string;
	rows: ImportRowDraft[];
}

/**
 * Resolved DB manual-valuation baseline for a given statement date.
 */
export interface ResolvedDbValuation {
	marketValue: number | null;
	date: IsoDate | null;
	isSameDate: boolean;
}

/**
 * Per-field diff metadata driving `<ImportDiffField>` state, comparison hints, and write checks.
 */
export interface ComputedFieldDiff {
	key: ImportFieldKey;
	label: string;
	policy: FieldEditPolicy;
	dbInputValue: string;
	aiInputValue: string;
	dbDisplay: string;
	aiDisplay: string;
	dbMetaNote: string | null;
	hasDiff: boolean;
	isUpdating: boolean;
	activeSource: FieldActiveSource;
}

/**
 * Complete computed diff and triage classification for a single draft row.
 */
export interface ComputedRowDiff {
	fields: Record<ImportFieldKey, ComputedFieldDiff>;
	changedKeys: ImportFieldKey[];
	unchangedKeys: ImportFieldKey[];
	classification: RfRowClassification;
	activeUpdateCount: number;
	detectedDiffCount: number;
	willFillBroker: boolean;
	dbValuation: ResolvedDbValuation;
}

/**
 * Outcome of validating and serializing selected draft rows into a confirmation command payload.
 */
export type BuildConfirmPayloadResult =
	| { ok: true; payload: ConfirmFixedIncomeImportInput }
	| { ok: false; error: string; focusRowIndex: number | null };

interface FieldDiffSpec<T> {
	key: ImportFieldKey;
	policy: FieldEditPolicy;
	db: T | null;
	ai: T | null;
	current: T | null;
	formatInput: (value: T) => string;
	formatDisplay?: (value: T) => string;
	equals?: (a: T, b: T) => boolean;
	isEffective?: (value: T) => boolean;
	allowClearing?: boolean;
	blankKeepsDb?: boolean;
	rawUnparseable?: boolean;
	dbEmptyDisplay?: string;
	lockedDisplay?: string;
	dbMetaNote?: string | null;
}

const AMOUNT_TOLERANCE_BRL = 0.005;
const RATE_TOLERANCE_PP = 0.0001;

// Mirrors server importer: only PRE and CDI_PCT treat DB rate === 0 as blank-fillable;
// spread indexers (SELIC_PLUS, CDI_PLUS, IPCA_PLUS) legitimately use 0% (e.g. Tesouro Selic flat).
const NON_SPREAD_ZERO_BLANK_INDEXERS = new Set<SupportedCurveIndexer>(['PRE', 'CDI_PCT']);

/**
 * Build the initial draft state from an incoming proposal and the user's current portfolio snapshot,
 * applying safe defaults (keep populated updatable fields, take statement for Mercado and blank fills).
 */
export function createInitialImportDraft(
	proposal: FixedIncomeImportProposal,
	assetById: ReadonlyMap<number, FixedIncomeImportAssetOption>
): ImportDraftState {
	const statementDate = proposal.statementDate;
	const selectedBrokerId =
		proposal.suggestedBrokerId !== null ? String(proposal.suggestedBrokerId) : '';

	const rows = proposal.rows.map((source, index) => {
		const targetAsset =
			source.suggestedAssetId !== null ? (assetById.get(source.suggestedAssetId) ?? null) : null;
		const targetValue = targetAsset ? String(targetAsset.id) : NEW_TARGET_VALUE;

		return {
			index,
			targetValue,
			suggestedAssetId: source.suggestedAssetId,
			confidence: source.confidence,
			matchReasons: source.matchReasons,
			source,
			values: buildInitialRowValues(source, targetAsset, statementDate)
		};
	});

	return {
		statementDate,
		selectedBrokerId,
		rows
	};
}

/**
 * Reinitialize a single row's editable values when the user reassigns its target asset
 * (`existing A -> existing B`, `existing -> NEW`, or `NEW -> existing`).
 */
export function buildInitialRowValues(
	source: MatchedFixedIncomeRow,
	asset: FixedIncomeImportAssetOption | null,
	statementDate: string
): Record<ImportFieldKey, string> {
	if (!asset) {
		return {
			name: source.name,
			rfType: source.rfType,
			ticker: source.ticker ?? '',
			issuer: source.issuer ?? '',
			indexer: source.indexer,
			ratePercent: formatEditableRate(source.ratePercent),
			buyDate: source.buyDate,
			maturityDate: source.maturityDate ?? '',
			investedAmount: formatEditableMoney(source.investedAmount),
			marketValue: formatEditableMoney(source.marketValue)
		};
	}

	const dbValuation = resolveDbValuation(asset, statementDate);
	const dbIssuer = cleanText(asset.issuer);
	const aiIssuer = cleanText(source.issuer);
	const dbTicker = cleanText(asset.ticker);
	const aiTicker = cleanText(source.ticker);
	const isLotLocked = isAssetLotHistoryLocked(asset);

	const rateCanBlankFill = canBlankFillRate(asset, source);
	let initialRate = formatEditableRate(asset.ratePercent);
	if (rateCanBlankFill && source.ratePercent !== null && source.ratePercent > 0) {
		initialRate = formatEditableRate(source.ratePercent);
	}

	let initialBuyDate = source.buyDate;
	let initialInvested = formatEditableMoney(source.investedAmount);
	if (isLotLocked) {
		initialBuyDate = asset.singleBuyDate ?? source.buyDate;
		initialInvested =
			asset.singleBuyAmount !== null ? formatEditableMoney(asset.singleBuyAmount) : '';
	} else if (asset.buyLotCount === 1) {
		// Safe default: preserve existing single BUY lot values until the user explicitly chooses Extrato.
		initialBuyDate = asset.singleBuyDate ?? source.buyDate;
		initialInvested = formatEditableMoney(asset.singleBuyAmount);
	}

	const marketHasDiff =
		source.marketValue !== null &&
		(dbValuation.marketValue === null ||
			!amountsEqual(dbValuation.marketValue, source.marketValue));

	return {
		// Safe default: keep populated DB name & issuer; auto-fill only when blank in DB.
		name: asset.name,
		rfType: asset.rfType ?? source.rfType,
		ticker: dbTicker ?? aiTicker ?? '',
		issuer: dbIssuer ?? aiIssuer ?? '',
		indexer: asset.indexer ?? source.indexer,
		ratePercent: initialRate,
		buyDate: initialBuyDate,
		maturityDate: asset.maturityDate ?? source.maturityDate ?? '',
		investedAmount: initialInvested,
		// Safe default: auto-select Extrato for Mercado when it differs from DB baseline; keep DB otherwise.
		marketValue: marketHasDiff
			? formatEditableMoney(source.marketValue)
			: formatEditableMoney(dbValuation.marketValue)
	};
}

/**
 * Re-sync untouched `marketValue` inputs when the user changes `statementDate` so a row sitting on
 * the old DB baseline doesn't turn into a phantom custom edit against the newly resolved date.
 */
export function syncRowsForStatementDateChange(
	rows: readonly ImportRowDraft[],
	assetById: ReadonlyMap<number, FixedIncomeImportAssetOption>,
	previousDate: string,
	nextDate: string
): void {
	if (previousDate === nextDate) return;

	for (const row of rows) {
		const asset = resolveTargetAsset(row.targetValue, assetById);
		if (!asset) continue;

		const prevVal = resolveDbValuation(asset, previousDate);
		const nextVal = resolveDbValuation(asset, nextDate);
		const raw = row.values.marketValue.trim();
		const parsed = parseEditableNumber(raw);

		const wasPrevDb =
			(prevVal.marketValue === null && raw === '') ||
			(prevVal.marketValue !== null &&
				parsed !== null &&
				amountsEqual(parsed, prevVal.marketValue));
		const wasAi =
			row.source.marketValue !== null &&
			parsed !== null &&
			amountsEqual(parsed, row.source.marketValue);

		// Preserve custom user-typed values; only re-apply safe defaults if the field was untouched.
		if (!wasPrevDb && !wasAi) continue;

		const nextHasDiff =
			row.source.marketValue !== null &&
			(nextVal.marketValue === null || !amountsEqual(nextVal.marketValue, row.source.marketValue));
		row.values.marketValue = nextHasDiff
			? formatEditableMoney(row.source.marketValue)
			: formatEditableMoney(nextVal.marketValue);
	}
}

/**
 * Resolve the latest manual valuation recorded on or before `statementDate`.
 * Intentionally ignores valuations strictly after `statementDate` so importing a historical
 * statement is never compared against (or suppressed by) a newer snapshot.
 */
export function resolveDbValuation(
	asset: FixedIncomeImportAssetOption,
	statementDate: string
): ResolvedDbValuation {
	if (!isIsoDate(statementDate) || asset.valuations.length === 0) {
		return { marketValue: null, date: null, isSameDate: false };
	}

	let latest: ExistingManualValuationSnapshot | null = null;
	for (const val of asset.valuations) {
		if (val.date > statementDate) continue;
		if (!latest || val.date >= latest.date) {
			latest = val;
		}
	}

	if (!latest) {
		return { marketValue: null, date: null, isSameDate: false };
	}

	return {
		marketValue: latest.marketValue,
		date: latest.date,
		isSameDate: latest.date === statementDate
	};
}

/**
 * Compute per-field diffs, safe policies, active write counts, and triage classification
 * for a single row against its currently selected target asset and statement date.
 */
export function computeRowDiff(
	row: ImportRowDraft,
	asset: FixedIncomeImportAssetOption | null,
	statementDate: string,
	selectedBrokerId: string
): ComputedRowDiff {
	if (!asset) {
		const fields = buildNewRowFieldDiffs(row);
		return {
			fields,
			changedKeys: [],
			unchangedKeys: [],
			classification: 'new',
			activeUpdateCount: 0,
			detectedDiffCount: 0,
			willFillBroker: false,
			dbValuation: { marketValue: null, date: null, isSameDate: false }
		};
	}

	const dbValuation = resolveDbValuation(asset, statementDate);
	const fields = computeExistingAssetFieldDiffs(row, asset, dbValuation);

	// Keep changedKeys purely structural (hasDiff) so editing a field inside the unaltered
	// disclosure never jumps the input mid-keystroke and steals focus.
	const changedKeys = IMPORT_FIELD_KEYS.filter((key) => fields[key].hasDiff);
	const unchangedKeys = IMPORT_FIELD_KEYS.filter((key) => !fields[key].hasDiff);

	// Account for header broker blank-fill so rows whose only write is filling brokerId
	// appear under "Com atualizações" rather than "Sem atualizações".
	const willFillBroker = asset.brokerId === null && selectedBrokerId.trim().length > 0;
	const activeFieldUpdates = IMPORT_FIELD_KEYS.filter((key) => fields[key].isUpdating).length;
	const activeUpdateCount = activeFieldUpdates + (willFillBroker ? 1 : 0);
	const detectedDiffCount = changedKeys.length + (willFillBroker ? 1 : 0);
	const classification: RfRowClassification =
		activeUpdateCount > 0 || detectedDiffCount > 0 ? 'updates' : 'unchanged';

	return {
		fields,
		changedKeys,
		unchangedKeys,
		classification,
		activeUpdateCount,
		detectedDiffCount,
		willFillBroker,
		dbValuation
	};
}

/**
 * Determine whether the user has made any meaningful edits or selections compared to the
 * initial snapshot (ignoring purely visual UI state like expanded rows or active tab).
 */
export function isDraftDirty(
	draft: ImportDraftState,
	initialSnapshot: ImportDraftState,
	selectedCount: number
): boolean {
	if (selectedCount > 0) return true;
	if (draft.statementDate !== initialSnapshot.statementDate) return true;
	if (draft.selectedBrokerId !== initialSnapshot.selectedBrokerId) return true;
	if (draft.rows.length !== initialSnapshot.rows.length) return true;

	for (let i = 0; i < draft.rows.length; i += 1) {
		const curr = draft.rows[i];
		const init = initialSnapshot.rows[i];
		if (curr.targetValue !== init.targetValue) return true;
		for (const key of IMPORT_FIELD_KEYS) {
			if (curr.values[key] !== init.values[key]) return true;
		}
	}

	return false;
}

/**
 * Validate selected rows via `confirmFixedIncomeImportSchema` and build the typed confirmation payload.
 * Emits `marketValue: null` when `Mercado` is kept at DB baseline, preserves exact unrounded
 * `singleBuyAmount` on `'keep'`, rejects duplicate existing targets, and falls back safely
 * for unchecked rows so excluded draft edits never fail schema validation.
 */
export function validateAndBuildConfirmPayload(
	draft: ImportDraftState,
	selectedIds: ReadonlySet<number>,
	assetById: ReadonlyMap<number, FixedIncomeImportAssetOption>
): BuildConfirmPayloadResult {
	if (selectedIds.size === 0) {
		return {
			ok: false,
			error: 'Selecione ao menos uma posição para importar.',
			focusRowIndex: null
		};
	}

	const rawRows = draft.rows.map((row) => {
		const targetAsset = resolveTargetAsset(row.targetValue, assetById);
		const targetAssetId = targetAsset ? targetAsset.id : null;
		if (!selectedIds.has(row.index)) {
			return buildExcludedFallbackRow(row, targetAssetId, draft.statementDate);
		}
		return projectIncludedRow(row, targetAsset, draft);
	});

	const parsed = confirmFixedIncomeImportSchema.safeParse({
		statementDate: draft.statementDate,
		brokerId: draft.selectedBrokerId ? Number(draft.selectedBrokerId) : null,
		rows: rawRows
	});

	if (!parsed.success) {
		const issue = parsed.error.issues.at(0);
		const rowIdx =
			issue?.path[0] === 'rows' && typeof issue.path[1] === 'number' ? issue.path[1] : null;
		const focusRowIndex = rowIdx !== null ? (draft.rows[rowIdx]?.index ?? rowIdx) : null;
		const message = issue?.message ?? 'Dados inválidos para importação.';
		return {
			ok: false,
			error: focusRowIndex !== null ? `Posição #${focusRowIndex + 1}: ${message}` : message,
			focusRowIndex
		};
	}

	return { ok: true, payload: parsed.data };
}

/**
 * Parse a pt-BR or dot-decimal number input string into a finite number, or null if blank/invalid.
 */
export function parseEditableNumber(raw: string): number | null {
	const cleaned = raw.trim().replace(/^R\$\s*/i, '');
	if (!cleaned) return null;
	const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
	const parsed = Number(normalized);
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Format a numeric BRL amount for pt-BR editing (e.g., 1180.12 -> "1.180,12").
 */
export function formatEditableMoney(value: number | null): string {
	if (value === null) return '';
	return formatNumberBR(value);
}

/**
 * Format a percentage rate for pt-BR editing (e.g., 7.5 -> "7,5", 110 -> "110").
 */
export function formatEditableRate(value: number | null): string {
	if (value === null) return '';
	const rounded = Math.round(value * 10000) / 10000;
	return String(rounded).replace('.', ',');
}

/**
 * Resolve the target `FixedIncomeImportAssetOption` for a row's `targetValue` string.
 */
export function resolveTargetAsset(
	targetValue: string,
	assetById: ReadonlyMap<number, FixedIncomeImportAssetOption>
): FixedIncomeImportAssetOption | null {
	if (targetValue === NEW_TARGET_VALUE) return null;
	const id = Number(targetValue);
	return Number.isFinite(id) ? (assetById.get(id) ?? null) : null;
}

/**
 * Return true when an existing asset's `BUY` lot fields must be locked from import edits
 * (2+ BUY lots or any disposal/amortization transaction).
 */
export function isAssetLotHistoryLocked(asset: FixedIncomeImportAssetOption): boolean {
	return asset.buyLotCount >= 2 || asset.hasNonBuyTransactions;
}

function projectIncludedRow(
	row: ImportRowDraft,
	targetAsset: FixedIncomeImportAssetOption | null,
	draft: ImportDraftState
): Record<string, unknown> {
	const isNew = targetAsset === null;
	const lotLocked = targetAsset !== null && isAssetLotHistoryLocked(targetAsset);
	const diff = computeRowDiff(row, targetAsset, draft.statementDate, draft.selectedBrokerId);

	let buyDate: string;
	let investedAmount: number;
	if (lotLocked) {
		// Locked lot history: server ignores BUY fields; pass valid schema-compliant values.
		buyDate = row.source.buyDate;
		investedAmount = row.source.investedAmount;
	} else {
		buyDate = row.values.buyDate.trim();
		// Safety check: when keeping the existing single BUY lot untouched, emit the exact unrounded
		// DB amount so 2-decimal display formatting never trips the server's > 0.005 BRL diff check.
		const parsedInvested = parseEditableNumber(row.values.investedAmount);
		const existingBuyAmount = targetAsset?.singleBuyAmount ?? null;
		if (
			existingBuyAmount !== null &&
			parsedInvested !== null &&
			diff.fields.investedAmount.activeSource === 'keep'
		) {
			investedAmount = existingBuyAmount;
		} else {
			investedAmount = parsedInvested ?? Number.NaN;
		}
	}

	let marketValue: number | null = null;
	if (isNew) {
		marketValue = parseOptionalEditableNumber(row.values.marketValue);
	} else if (diff.fields.marketValue.isUpdating) {
		marketValue = parseEditableNumber(row.values.marketValue) ?? Number.NaN;
	}

	return {
		included: true,
		targetAssetId: targetAsset ? targetAsset.id : null,
		name: row.values.name,
		rfType: row.values.rfType,
		ticker: cleanText(row.values.ticker),
		issuer: cleanText(row.values.issuer),
		indexer: row.values.indexer,
		ratePercent: parseOptionalEditableNumber(row.values.ratePercent),
		buyDate,
		maturityDate: cleanText(row.values.maturityDate),
		investedAmount,
		marketValue,
		quantity: row.source.quantity
	};
}

function buildExcludedFallbackRow(
	row: ImportRowDraft,
	targetAssetId: number | null,
	statementDate: string
): Record<string, unknown> {
	// Safety check: unchecked rows are skipped by the backend, so serialize valid values from the
	// immutable source snapshot in case the user typed invalid draft text before unchecking.
	return {
		included: false,
		targetAssetId,
		name: row.source.name.trim() || 'Ativo',
		rfType: row.source.rfType,
		ticker: row.source.ticker,
		issuer: row.source.issuer,
		indexer: row.source.indexer,
		ratePercent: row.source.ratePercent,
		buyDate: isIsoDate(row.source.buyDate) ? row.source.buyDate : statementDate,
		maturityDate: row.source.maturityDate,
		investedAmount: row.source.investedAmount > 0 ? row.source.investedAmount : 1,
		marketValue: null,
		quantity: row.source.quantity
	};
}

function buildNewRowFieldDiffs(row: ImportRowDraft): Record<ImportFieldKey, ComputedFieldDiff> {
	const entries = IMPORT_FIELD_KEYS.map((key) => {
		const field: ComputedFieldDiff = {
			key,
			label: IMPORT_FIELD_LABELS[key],
			policy: 'new',
			dbInputValue: '',
			aiInputValue: row.values[key],
			dbDisplay: '—',
			aiDisplay: row.values[key] || '—',
			dbMetaNote: null,
			hasDiff: false,
			isUpdating: false,
			activeSource: 'ai'
		};
		return [key, field] as const;
	});
	return Object.fromEntries(entries) as Record<ImportFieldKey, ComputedFieldDiff>;
}

function computeExistingAssetFieldDiffs(
	row: ImportRowDraft,
	asset: FixedIncomeImportAssetOption,
	dbValuation: ResolvedDbValuation
): Record<ImportFieldKey, ComputedFieldDiff> {
	const dbTicker = cleanText(asset.ticker);
	const dbIssuer = cleanText(asset.issuer);
	const lotPolicy = resolveLotPolicy(asset);
	const multiLotDisplay =
		lotPolicy === 'locked-lot-history' && asset.buyLotCount >= 2
			? `${asset.buyLotCount} lotes`
			: undefined;

	const buyDateRaw = row.values.buyDate.trim();
	const buyDateCurrent = isIsoDate(buyDateRaw) ? buyDateRaw : null;
	const maturityRaw = row.values.maturityDate.trim();
	const maturityCurrent = isIsoDate(maturityRaw) ? maturityRaw : null;

	const investedRaw = row.values.investedAmount.trim();
	const investedParsed = parseEditableNumber(investedRaw);
	const marketRaw = row.values.marketValue.trim();
	const marketParsed = parseEditableNumber(marketRaw);
	let dbValuationNote: string | null = null;
	if (dbValuation.date !== null) {
		dbValuationNote = dbValuation.isSameDate ? 'mesma data' : `em ${isoToBrDate(dbValuation.date)}`;
	}

	return {
		name: buildFieldDiff({
			key: 'name',
			policy: 'updatable',
			db: cleanText(asset.name),
			ai: cleanText(row.source.name),
			current: cleanText(row.values.name),
			formatInput: identity
		}),
		rfType: buildFieldDiff<RfType>({
			key: 'rfType',
			policy: asset.rfType !== null ? 'locked-populated' : 'blank-fill',
			db: asset.rfType,
			ai: row.source.rfType,
			current: (cleanText(row.values.rfType) as RfType | null) ?? null,
			formatInput: identity,
			formatDisplay: (val) => RF_TYPE_LABELS[val]
		}),
		ticker: buildFieldDiff({
			key: 'ticker',
			policy: dbTicker !== null ? 'locked-populated' : 'blank-fill',
			db: dbTicker,
			ai: cleanText(row.source.ticker),
			current: cleanText(row.values.ticker),
			formatInput: identity
		}),
		issuer: buildFieldDiff({
			key: 'issuer',
			policy: dbIssuer !== null ? 'updatable' : 'blank-fill',
			db: dbIssuer,
			ai: cleanText(row.source.issuer),
			current: cleanText(row.values.issuer),
			allowClearing: true,
			formatInput: identity
		}),
		indexer: buildFieldDiff<SupportedCurveIndexer>({
			key: 'indexer',
			policy: asset.indexer !== null ? 'locked-populated' : 'blank-fill',
			db: asset.indexer,
			ai: row.source.indexer,
			current: (cleanText(row.values.indexer) as SupportedCurveIndexer | null) ?? null,
			formatInput: identity,
			formatDisplay: (val) => INDEXER_LABELS[val]
		}),
		ratePercent: buildFieldDiff({
			key: 'ratePercent',
			policy: canBlankFillRate(asset, row.source) ? 'blank-fill' : 'locked-populated',
			db: asset.ratePercent,
			ai: row.source.ratePercent,
			current: parseEditableNumber(row.values.ratePercent),
			equals: ratesEqual,
			// Safety check: shield missing or zero AI/input rates from appearing as updates on blank DB rate.
			isEffective: (val) => val > 0,
			formatInput: formatEditableRate,
			formatDisplay: (val) => `${formatEditableRate(val)}%`
		}),
		buyDate: buildFieldDiff<IsoDate>({
			key: 'buyDate',
			policy: lotPolicy,
			db: lotPolicy === 'blank-fill' ? null : asset.singleBuyDate,
			ai: row.source.buyDate,
			current: buyDateCurrent,
			rawUnparseable: buyDateRaw.length > 0 && buyDateCurrent === null,
			lockedDisplay: multiLotDisplay,
			formatInput: identity,
			formatDisplay: isoToBrDate
		}),
		maturityDate: buildFieldDiff<IsoDate>({
			key: 'maturityDate',
			policy: asset.maturityDate !== null ? 'locked-populated' : 'blank-fill',
			db: asset.maturityDate,
			ai: row.source.maturityDate,
			current: maturityCurrent,
			rawUnparseable: maturityRaw.length > 0 && maturityCurrent === null,
			formatInput: identity,
			formatDisplay: isoToBrDate
		}),
		investedAmount: buildFieldDiff({
			key: 'investedAmount',
			policy: lotPolicy,
			db: lotPolicy === 'blank-fill' ? null : asset.singleBuyAmount,
			ai: row.source.investedAmount,
			current: investedParsed,
			equals: amountsEqual,
			isEffective: lotPolicy === 'blank-fill' ? (val) => val > 0 : undefined,
			blankKeepsDb: true,
			rawUnparseable: investedRaw.length > 0 && investedParsed === null,
			lockedDisplay: multiLotDisplay,
			formatInput: formatNumberBR,
			formatDisplay: (val) => formatBRL(d(val))
		}),
		marketValue: buildFieldDiff({
			key: 'marketValue',
			policy: dbValuation.marketValue !== null ? 'updatable' : 'blank-fill',
			db: dbValuation.marketValue,
			ai: row.source.marketValue,
			current: marketParsed,
			equals: amountsEqual,
			blankKeepsDb: true,
			rawUnparseable: marketRaw.length > 0 && marketParsed === null,
			dbEmptyDisplay: 'Curva',
			dbMetaNote: dbValuationNote,
			formatInput: formatNumberBR,
			formatDisplay: (val) => formatBRL(d(val))
		})
	};
}

function buildFieldDiff<T>(spec: FieldDiffSpec<T>): ComputedFieldDiff {
	const {
		key,
		policy,
		db,
		ai,
		current,
		formatInput,
		formatDisplay = formatInput,
		equals = Object.is,
		isEffective,
		allowClearing = false,
		blankKeepsDb = false,
		rawUnparseable = false,
		dbEmptyDisplay = '—',
		lockedDisplay,
		dbMetaNote = null
	} = spec;

	const dbInputValue = db !== null ? formatInput(db) : '';
	const aiInputValue = ai !== null ? formatInput(ai) : '';
	const dbDisplay = lockedDisplay ?? (db !== null ? formatDisplay(db) : dbEmptyDisplay);
	const aiDisplay = ai !== null ? formatDisplay(ai) : '—';

	if (policy === 'locked-populated' || policy === 'locked-lot-history') {
		return {
			key,
			label: IMPORT_FIELD_LABELS[key],
			policy,
			dbInputValue,
			aiInputValue,
			dbDisplay,
			aiDisplay,
			dbMetaNote,
			hasDiff: false,
			isUpdating: false,
			activeSource: 'keep'
		};
	}

	const aiEffective = ai !== null && (!isEffective || isEffective(ai));
	const currentEffective = current !== null && (!isEffective || isEffective(current));
	const hasDiff =
		policy === 'blank-fill' ? aiEffective : aiEffective && (db === null || !equals(ai, db));

	let isUpdating: boolean;
	let activeSource: FieldActiveSource;

	if (rawUnparseable) {
		isUpdating = true;
		activeSource = 'custom';
	} else if (policy === 'blank-fill') {
		isUpdating = currentEffective;
		if (!currentEffective) {
			activeSource = 'keep';
		} else if (hasDiff && ai !== null && equals(current, ai)) {
			activeSource = 'ai';
		} else {
			activeSource = 'custom';
		}
	} else {
		const matchesDb =
			(current === null && db === null) || (current !== null && db !== null && equals(current, db));
		isUpdating = currentEffective ? !matchesDb : allowClearing && db !== null;

		if (matchesDb || (!currentEffective && blankKeepsDb)) {
			activeSource = 'keep';
		} else if (currentEffective && hasDiff && ai !== null && equals(current, ai)) {
			activeSource = 'ai';
		} else {
			activeSource = 'custom';
		}
	}

	return {
		key,
		label: IMPORT_FIELD_LABELS[key],
		policy,
		dbInputValue,
		aiInputValue,
		dbDisplay,
		aiDisplay,
		dbMetaNote,
		hasDiff,
		isUpdating,
		activeSource
	};
}

function resolveLotPolicy(asset: FixedIncomeImportAssetOption): FieldEditPolicy {
	if (isAssetLotHistoryLocked(asset)) return 'locked-lot-history';
	return asset.buyLotCount === 0 ? 'blank-fill' : 'updatable';
}

function canBlankFillRate(
	asset: FixedIncomeImportAssetOption,
	source: MatchedFixedIncomeRow
): boolean {
	if (asset.ratePercent === null) return true;
	// Safety check: only treat DB rate === 0 as blank-fillable when the indexer matches and is
	// non-spread (PRE or CDI_PCT), matching applyFixedIncomeTermsPatch on the server.
	return (
		asset.ratePercent === 0 &&
		asset.indexer !== null &&
		source.indexer === asset.indexer &&
		NON_SPREAD_ZERO_BLANK_INDEXERS.has(asset.indexer)
	);
}

function parseOptionalEditableNumber(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	return parseEditableNumber(trimmed) ?? Number.NaN;
}

function identity(value: string): string {
	return value;
}

function amountsEqual(a: number, b: number): boolean {
	return Math.abs(a - b) < AMOUNT_TOLERANCE_BRL;
}

function ratesEqual(a: number, b: number): boolean {
	return Math.abs(a - b) < RATE_TOLERANCE_PP;
}

function cleanText(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : null;
}
