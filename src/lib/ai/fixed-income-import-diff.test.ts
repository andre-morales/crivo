import { describe, expect, it } from 'vitest';
import type {
	BrokerMatchOption,
	FixedIncomeImportProposal,
	MatchedFixedIncomeRow
} from '#lib/ai/fixed-income-import-schema';
import { toIsoDate } from '#lib/utils/date';
import {
	buildInitialRowValues,
	computeRowDiff,
	createInitialImportDraft,
	type FixedIncomeImportAssetOption,
	groupRowsByBroker,
	NEW_TARGET_VALUE,
	resolveDbValuation,
	syncRowForStatementDateChange,
	validateAndBuildConfirmPayload
} from './fixed-income-import-diff';

const BROKERS: BrokerMatchOption[] = [
	{ id: 1, name: 'Inter' },
	{ id: 2, name: 'BTG Pactual' },
	{ id: 3, name: 'XP Investimentos' }
];
const BROKER_NAME_BY_ID = new Map(BROKERS.map((broker) => [broker.id, broker.name]));

function makeAsset(
	overrides: Partial<FixedIncomeImportAssetOption> = {}
): FixedIncomeImportAssetOption {
	return {
		id: 10,
		name: 'CRI MRV E4 S442',
		ticker: '22B0006022',
		rfType: 'CRI',
		issuer: 'MRV',
		brokerId: 1,
		indexer: 'IPCA_PLUS',
		ratePercent: 7.5,
		maturityDate: toIsoDate('2030-05-15'),
		buyLotCount: 1,
		hasNonBuyTransactions: false,
		singleBuyDate: toIsoDate('2025-02-01'),
		singleBuyAmount: 1000,
		valuations: [{ date: toIsoDate('2026-11-02'), marketValue: 1162.4 }],
		...overrides
	};
}

function makeMatchedRow(overrides: Partial<MatchedFixedIncomeRow> = {}): MatchedFixedIncomeRow {
	return {
		name: 'CRI MRV E4 S442 RIZA SEC',
		rfType: 'CRI',
		ticker: '22B0006022',
		issuer: 'MRV Engenharia',
		indexer: 'IPCA_PLUS',
		ratePercent: 7.5,
		buyDate: toIsoDate('2025-02-01'),
		maturityDate: toIsoDate('2030-05-15'),
		investedAmount: 1175.01,
		grossValue: 1185.0,
		irAmount: 0,
		netValue: 1185.0,
		marketValue: 1180.12,
		quantity: null,
		statementDate: toIsoDate('2026-12-09'),
		statementDateEstimated: false,
		detectedBrokerName: 'Inter',
		suggestedBrokerId: 1,
		inferredTaxRegime: 'EXEMPT',
		taxWarning: null,
		suggestedAssetId: 10,
		confidence: 'HIGH',
		matchScore: 115,
		matchReasons: ['Código idêntico'],
		...overrides
	};
}

function makeProposal(rows: MatchedFixedIncomeRow[]): FixedIncomeImportProposal {
	return {
		skippedNonRfCount: 1,
		rows
	};
}

describe('fixed-income-import-diff', () => {
	it('applies safe defaults: Mercado and blank fields take Extrato while populated updatables keep Atual', () => {
		const asset = makeAsset({ issuer: null, ticker: null });
		const assetMap = new Map([[asset.id, asset]]);
		const draft = createInitialImportDraft(makeProposal([makeMatchedRow()]), assetMap);

		const [row] = draft.rows;
		const diff = computeRowDiff(row, asset, BROKER_NAME_BY_ID);

		// Name and single-lot investedAmount default safely to Atual (detected diff, not yet updating)
		expect(row.values.name).toBe('CRI MRV E4 S442');
		expect(diff.fields.name.hasDiff).toBe(true);
		expect(diff.fields.name.activeSource).toBe('keep');
		expect(diff.fields.name.isUpdating).toBe(false);

		expect(row.values.investedAmount).toBe('1.000,00');
		expect(diff.fields.investedAmount.hasDiff).toBe(true);
		expect(diff.fields.investedAmount.activeSource).toBe('keep');
		expect(diff.fields.investedAmount.isUpdating).toBe(false);

		// Blank DB fields (issuer, ticker) and changed Mercado default to Extrato (actively updating)
		expect(row.values.issuer).toBe('MRV Engenharia');
		expect(diff.fields.issuer.activeSource).toBe('ai');
		expect(diff.fields.issuer.isUpdating).toBe(true);

		expect(row.values.ticker).toBe('22B0006022');
		expect(diff.fields.ticker.activeSource).toBe('ai');
		expect(diff.fields.ticker.isUpdating).toBe(true);

		expect(row.values.marketValue).toBe('1.180,12');
		expect(diff.fields.marketValue.activeSource).toBe('ai');
		expect(diff.fields.marketValue.isUpdating).toBe(true);
		expect(diff.fields.marketValue.dbMetaNote).toBe('em 02/11/2026');

		expect(diff.classification).toBe('updates');
		expect(diff.activeUpdateCount).toBe(3);
		expect(diff.detectedDiffCount).toBe(5);
		expect(diff.totalUpdateCount).toBe(5);
	});

	it('shields missing/0 extracted rates, omitted optional issuers, and spread 0% DB rates', () => {
		const positiveDbAsset = makeAsset({ ratePercent: 7.5, issuer: 'Emissor DB' });
		const spreadZeroAsset = makeAsset({ id: 11, indexer: 'SELIC_PLUS', ratePercent: 0 });
		const preZeroAsset = makeAsset({ id: 12, indexer: 'PRE', ratePercent: 0 });
		const assetMap = new Map([
			[positiveDbAsset.id, positiveDbAsset],
			[spreadZeroAsset.id, spreadZeroAsset],
			[preZeroAsset.id, preZeroAsset]
		]);

		const draft = createInitialImportDraft(
			makeProposal([
				makeMatchedRow({
					suggestedAssetId: positiveDbAsset.id,
					name: positiveDbAsset.name,
					issuer: null, // omitted in PDF -> must NOT suggest wiping DB issuer
					ratePercent: 0, // fabricated 0 -> must NOT appear as diff
					investedAmount: 1000,
					marketValue: 1162.4 // same as latest DB valuation -> Sem atualizações
				}),
				makeMatchedRow({
					suggestedAssetId: spreadZeroAsset.id,
					name: spreadZeroAsset.name,
					indexer: 'SELIC_PLUS',
					ratePercent: 0.15, // must NOT overwrite valid SELIC_PLUS 0%
					investedAmount: 1000,
					marketValue: 1162.4
				}),
				makeMatchedRow({
					suggestedAssetId: preZeroAsset.id,
					name: preZeroAsset.name,
					indexer: 'PRE',
					ratePercent: 13.5, // PRE 0% with matching indexer IS blank-fillable
					investedAmount: 1000,
					marketValue: 1162.4
				})
			]),
			assetMap
		);

		const diff0 = computeRowDiff(draft.rows[0], positiveDbAsset, BROKER_NAME_BY_ID);
		expect(diff0.fields.ratePercent.hasDiff).toBe(false);
		expect(diff0.fields.ratePercent.policy).toBe('locked-populated');
		expect(diff0.fields.issuer.hasDiff).toBe(false);
		expect(draft.rows[0].values.issuer).toBe('Emissor DB');
		expect(diff0.classification).toBe('unchanged');

		const diff1 = computeRowDiff(draft.rows[1], spreadZeroAsset, BROKER_NAME_BY_ID);
		expect(diff1.fields.ratePercent.policy).toBe('locked-populated');
		expect(diff1.fields.ratePercent.hasDiff).toBe(false);

		const diff2 = computeRowDiff(draft.rows[2], preZeroAsset, BROKER_NAME_BY_ID);
		expect(diff2.fields.ratePercent.policy).toBe('blank-fill');
		expect(diff2.fields.ratePercent.hasDiff).toBe(true);
		expect(diff2.fields.ratePercent.isUpdating).toBe(true);
		expect(draft.rows[2].values.ratePercent).toBe('13,5');
	});

	it('resolves historical valuations without leaking future snapshots and syncs per-row statementDate changes', () => {
		const asset = makeAsset({
			valuations: [
				{ date: toIsoDate('2026-09-30'), marketValue: 1100.0 },
				{ date: toIsoDate('2026-11-30'), marketValue: 1180.12 }
			]
		});

		// Strictly before first valuation -> curva (must NOT fall back to future Nov snapshot)
		expect(resolveDbValuation(asset, '2026-08-31')).toEqual({
			marketValue: null,
			date: null,
			isSameDate: false
		});

		// Same date match
		expect(resolveDbValuation(asset, '2026-09-30')).toEqual({
			marketValue: 1100.0,
			date: '2026-09-30',
			isSameDate: true
		});

		// Later statementDate with equal value to Nov snapshot -> Sem atualizações
		const assetMap = new Map([[asset.id, asset]]);
		const draft = createInitialImportDraft(
			makeProposal([
				makeMatchedRow({
					name: asset.name,
					issuer: asset.issuer,
					investedAmount: 1000,
					marketValue: 1180.12
				})
			]),
			assetMap
		);
		const diffDec = computeRowDiff(draft.rows[0], asset, BROKER_NAME_BY_ID);
		expect(diffDec.classification).toBe('unchanged');

		// Changing row statementDate back to 2026-10-15 compares against Sept (1100) -> auto-updates
		draft.rows[0].statementDate = '2026-10-15';
		syncRowForStatementDateChange(draft.rows[0], asset, '2026-12-09', '2026-10-15');
		const diffOct = computeRowDiff(draft.rows[0], asset, BROKER_NAME_BY_ID);
		expect(diffOct.fields.marketValue.hasDiff).toBe(true);
		expect(diffOct.fields.marketValue.activeSource).toBe('ai');
		expect(diffOct.fields.marketValue.dbMetaNote).toBe('em 30/09/2026');
	});

	it('handles brokerId as a standard diffable field (blank-fill vs locked-populated) alongside lot locks', () => {
		const multiLot = makeAsset({
			id: 20,
			buyLotCount: 2,
			brokerId: null,
			valuations: [{ date: toIsoDate('2026-12-09'), marketValue: 1180.12 }]
		});
		const partialSold = makeAsset({
			id: 21,
			buyLotCount: 1,
			brokerId: 2,
			hasNonBuyTransactions: true
		});
		const assetMap = new Map([
			[multiLot.id, multiLot],
			[partialSold.id, partialSold]
		]);

		const draft = createInitialImportDraft(
			makeProposal([
				makeMatchedRow({
					suggestedAssetId: multiLot.id,
					name: multiLot.name,
					issuer: multiLot.issuer,
					investedAmount: 5000,
					marketValue: 1180.12,
					suggestedBrokerId: 1
				}),
				makeMatchedRow({
					suggestedAssetId: partialSold.id,
					name: partialSold.name,
					issuer: partialSold.issuer,
					suggestedBrokerId: 1
				})
			]),
			assetMap
		);

		const multiDiff = computeRowDiff(draft.rows[0], multiLot, BROKER_NAME_BY_ID);
		expect(multiDiff.fields.buyDate.policy).toBe('locked-lot-history');
		expect(multiDiff.fields.investedAmount.policy).toBe('locked-lot-history');
		expect(multiDiff.fields.investedAmount.hasDiff).toBe(false);
		expect(multiDiff.fields.brokerId.policy).toBe('blank-fill');
		expect(multiDiff.fields.brokerId.dbDisplay).toBe('Sem corretora');
		expect(multiDiff.fields.brokerId.aiDisplay).toBe('Inter');
		expect(multiDiff.fields.brokerId.isUpdating).toBe(true);
		expect(multiDiff.activeUpdateCount).toBe(1);
		expect(multiDiff.classification).toBe('updates');

		// Clearing row broker returns brokerId activeSource to 'keep' (detected diff remains 1, active becomes 0)
		draft.rows[0].values.brokerId = '';
		const clearedBrokerDiff = computeRowDiff(draft.rows[0], multiLot, BROKER_NAME_BY_ID);
		expect(clearedBrokerDiff.fields.brokerId.activeSource).toBe('keep');
		expect(clearedBrokerDiff.fields.brokerId.isUpdating).toBe(false);
		expect(clearedBrokerDiff.activeUpdateCount).toBe(0);

		// Existing populated brokerId is locked-populated
		const partialDiff = computeRowDiff(draft.rows[1], partialSold, BROKER_NAME_BY_ID);
		expect(partialDiff.fields.buyDate.policy).toBe('locked-lot-history');
		expect(partialDiff.fields.investedAmount.policy).toBe('locked-lot-history');
		expect(partialDiff.fields.brokerId.policy).toBe('locked-populated');
		expect(partialDiff.fields.brokerId.dbDisplay).toBe('BTG Pactual');
		expect(partialDiff.fields.brokerId.hasDiff).toBe(false);
	});

	it('groups rows alphabetically by effective broker with Sem corretora last', () => {
		const btgAsset = makeAsset({ id: 10, brokerId: 2 });
		const blankBrokerAsset = makeAsset({ id: 11, brokerId: null });
		const assetMap = new Map([
			[btgAsset.id, btgAsset],
			[blankBrokerAsset.id, blankBrokerAsset]
		]);

		const draft = createInitialImportDraft(
			makeProposal([
				makeMatchedRow({ suggestedAssetId: null, name: 'Sem Corretora', suggestedBrokerId: null }),
				makeMatchedRow({ suggestedAssetId: null, name: 'XP Novo', suggestedBrokerId: 3 }),
				makeMatchedRow({
					suggestedAssetId: btgAsset.id,
					name: 'BTG Existente',
					suggestedBrokerId: 1 // existing asset's brokerId (BTG=2) takes precedence
				}),
				makeMatchedRow({
					suggestedAssetId: blankBrokerAsset.id,
					name: 'Inter Blank Fill',
					suggestedBrokerId: 1
				})
			]),
			assetMap
		);

		const evaluated = draft.rows.map((row) => ({
			row,
			targetAsset:
				row.targetValue === NEW_TARGET_VALUE
					? null
					: (assetMap.get(Number(row.targetValue)) ?? null)
		}));

		const groups = groupRowsByBroker(evaluated, BROKERS);
		expect(groups.map((g) => g.brokerName)).toEqual([
			'BTG Pactual',
			'Inter',
			'XP Investimentos',
			'Sem corretora'
		]);
		expect(groups[0].items.map((i) => i.row.source.name)).toEqual(['BTG Existente']);
		expect(groups[1].items.map((i) => i.row.source.name)).toEqual(['Inter Blank Fill']);
		expect(groups[2].items.map((i) => i.row.source.name)).toEqual(['XP Novo']);
		expect(groups[3].items.map((i) => i.row.source.name)).toEqual(['Sem Corretora']);
	});

	it('recomputes diffs on target reassignment and builds honest per-row payloads', () => {
		const assetA = makeAsset({ id: 10, singleBuyAmount: 1000.004 });
		const assetB = makeAsset({ id: 20, name: 'Outro Ativo', valuations: [] });
		const assetMap = new Map([
			[assetA.id, assetA],
			[assetB.id, assetB]
		]);

		const proposal = makeProposal([
			makeMatchedRow({
				suggestedAssetId: assetA.id,
				ratePercent: null,
				statementDate: toIsoDate('2026-12-08'),
				suggestedBrokerId: 1
			}),
			makeMatchedRow({
				suggestedAssetId: null,
				name: 'CDB Novo',
				ratePercent: null,
				statementDate: toIsoDate('2026-12-09'),
				suggestedBrokerId: 2
			})
		]);

		const draft = createInitialImportDraft(proposal, assetMap);

		// Keep Mercado at Atual on row 0 -> must emit marketValue: null and exact unrounded singleBuyAmount
		draft.rows[0].values.marketValue = '1.162,40';
		// Type garbage on row 1 while leaving it unchecked -> must NOT block confirmation of row 0
		draft.rows[1].values.investedAmount = 'abc';

		const res = validateAndBuildConfirmPayload(draft, new Set([0]), assetMap);
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.payload.rows[0].included).toBe(true);
			expect(res.payload.rows[0].statementDate).toBe('2026-12-08');
			expect(res.payload.rows[0].brokerId).toBe(1);
			expect(res.payload.rows[0].marketValue).toBeNull();
			expect(res.payload.rows[0].investedAmount).toBe(1000.004);
			expect(res.payload.rows[1].included).toBe(false);
			expect(res.payload.rows[1].investedAmount).toBe(1175.01);
		}

		// Selecting row 1 (NEW) with missing ratePercent must fail and point focusRowIndex to 1
		draft.rows[1].values.investedAmount = '1.175,01';
		const missingRate = validateAndBuildConfirmPayload(draft, new Set([1]), assetMap);
		expect(missingRate.ok).toBe(false);
		if (!missingRate.ok) {
			expect(missingRate.focusRowIndex).toBe(1);
			expect(missingRate.error).toContain('taxa');
		}

		// Reassigning row 1 to assetA while row 0 also targets assetA -> duplicate target blocked
		draft.rows[1].targetValue = String(assetA.id);
		draft.rows[1].values = buildInitialRowValues(
			draft.rows[1].source,
			assetA,
			draft.rows[1].statementDate
		);
		const dupTarget = validateAndBuildConfirmPayload(draft, new Set([0, 1]), assetMap);
		expect(dupTarget.ok).toBe(false);
		if (!dupTarget.ok) {
			expect(dupTarget.focusRowIndex).toBe(1);
			expect(dupTarget.error).toContain('já foi selecionado');
		}

		// Reassigning row 0 to NEW restores extracted source values
		draft.rows[0].targetValue = NEW_TARGET_VALUE;
		draft.rows[0].values = buildInitialRowValues(
			draft.rows[0].source,
			null,
			draft.rows[0].statementDate
		);
		expect(draft.rows[0].values.name).toBe('CRI MRV E4 S442 RIZA SEC');
		expect(draft.rows[0].values.ratePercent).toBe('');
	});

	it('validates per-row calendar dates and unparseable numeric inputs via Zod with row focus', () => {
		const asset = makeAsset({ id: 10, singleBuyAmount: 1000 });
		const assetMap = new Map([[asset.id, asset]]);
		const draft = createInitialImportDraft(
			makeProposal([makeMatchedRow({ suggestedAssetId: asset.id })]),
			assetMap
		);

		// Invalid calendar date (Feb 31) on row 0 rejected with focus on row 0
		draft.rows[0].statementDate = '2026-02-31';
		const badStmtDate = validateAndBuildConfirmPayload(draft, new Set([0]), assetMap);
		expect(badStmtDate.ok).toBe(false);
		if (!badStmtDate.ok) {
			expect(badStmtDate.focusRowIndex).toBe(0);
			expect(badStmtDate.error).toContain('Posição #1:');
		}
		draft.rows[0].statementDate = '2026-12-09';

		// Unparseable text in optional numeric field fails instead of silently becoming null
		draft.rows[0].values.marketValue = 'abc';
		const badMarket = validateAndBuildConfirmPayload(draft, new Set([0]), assetMap);
		expect(badMarket.ok).toBe(false);
		if (!badMarket.ok) {
			expect(badMarket.focusRowIndex).toBe(0);
			expect(badMarket.error).toContain('Posição #1:');
		}
		draft.rows[0].values.marketValue = '1.162,40';

		// Unparseable text in investedAmount fails instead of keeping DB amount
		draft.rows[0].values.investedAmount = 'xyz';
		const badInvested = validateAndBuildConfirmPayload(draft, new Set([0]), assetMap);
		expect(badInvested.ok).toBe(false);
		if (!badInvested.ok) {
			expect(badInvested.focusRowIndex).toBe(0);
		}
	});

	it('includes manual edits to unchanged fields in totalUpdateCount so applied never exceeds total', () => {
		const asset = makeAsset({ id: 10 });
		const assetMap = new Map([[asset.id, asset]]);
		const draft = createInitialImportDraft(
			makeProposal([
				makeMatchedRow({
					suggestedAssetId: asset.id,
					name: asset.name,
					issuer: asset.issuer,
					investedAmount: 1000,
					marketValue: 1162.4
				})
			]),
			assetMap
		);

		const initialDiff = computeRowDiff(draft.rows[0], asset, BROKER_NAME_BY_ID);
		expect(initialDiff.activeUpdateCount).toBe(0);
		expect(initialDiff.detectedDiffCount).toBe(0);
		expect(initialDiff.totalUpdateCount).toBe(0);

		// Manually editing an unchanged field (name) yields 1/1 rather than 1/0
		draft.rows[0].values.name = 'CRI MRV Renomeado';
		const editedDiff = computeRowDiff(draft.rows[0], asset, BROKER_NAME_BY_ID);
		expect(editedDiff.detectedDiffCount).toBe(0);
		expect(editedDiff.activeUpdateCount).toBe(1);
		expect(editedDiff.totalUpdateCount).toBe(1);
		expect(editedDiff.classification).toBe('updates');
	});
});
