import { describe, expect, it } from 'vitest';
import { toIsoDate } from '#lib/utils/date';
import type {
	BrokerMatchOption,
	ExistingFixedIncomeCandidate,
	ExtractedFixedIncomeRow,
	FixedIncomeStatementExtraction
} from './fixed-income-import-schema';
import { matchExtractedFixedIncomePositions } from './fixed-income-matcher';

const TODAY = toIsoDate('2026-12-09');

function makeRow(overrides: Partial<ExtractedFixedIncomeRow> = {}): ExtractedFixedIncomeRow {
	return {
		name: 'CDB Banco X 115% CDI',
		rfType: 'CDB',
		ticker: 'CDB-001',
		issuer: 'Banco X',
		indexer: 'CDI_PCT',
		ratePercent: 115,
		buyDate: '2025-01-15',
		maturityDate: '2028-01-15',
		investedAmount: 10000,
		grossValue: 11200,
		irAmount: 210,
		netValue: 10990,
		marketValue: 11150,
		quantity: null,
		brokerName: 'BTG Pactual Digital',
		statementDate: '2026-12-08',
		...overrides
	};
}

function makeCandidate(
	overrides: Partial<ExistingFixedIncomeCandidate> = {}
): ExistingFixedIncomeCandidate {
	return {
		id: 10,
		name: 'CDB Banco X',
		ticker: 'CDB001',
		rfType: 'CDB',
		issuer: 'Banco X',
		brokerId: 1,
		indexer: 'CDI_PCT',
		ratePercent: 115,
		maturityDate: toIsoDate('2028-01-15'),
		openQuantity: 1,
		totalBuyAmount: 10000,
		buyLots: [{ date: toIsoDate('2025-01-15'), grossAmount: 10000 }],
		hasNonBuyTransactions: false,
		valuations: [],
		...overrides
	};
}

function makeExtraction(
	overrides: Partial<FixedIncomeStatementExtraction> = {}
): FixedIncomeStatementExtraction {
	return {
		skippedNonRfCount: 2,
		positions: [makeRow()],
		...overrides
	};
}

describe('matchExtractedFixedIncomePositions', () => {
	const brokers: BrokerMatchOption[] = [
		{ id: 1, name: 'BTG Pactual' },
		{ id: 2, name: 'Itaú Personnalité' }
	];

	it('assigns HIGH confidence on normalized ticker + maturity + buyDate + investedAmount match', () => {
		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction(),
			[makeCandidate()],
			brokers,
			TODAY
		);

		expect(proposal.skippedNonRfCount).toBe(2);

		const [row] = proposal.rows;
		expect(row.statementDate).toBe('2026-12-08');
		expect(row.statementDateEstimated).toBe(false);
		expect(row.detectedBrokerName).toBe('BTG Pactual Digital');
		expect(row.suggestedBrokerId).toBe(1);
		expect(row.suggestedAssetId).toBe(10);
		expect(row.confidence).toBe('HIGH');
		expect(row.matchScore).toBeGreaterThanOrEqual(115);
		expect(row.matchReasons).toEqual(
			expect.arrayContaining([
				'Código idêntico',
				'Vencimento idêntico',
				'Data e valor de aplicação idênticos'
			])
		);
		expect(row.taxWarning).toBeNull();
	});

	it('assigns MEDIUM confidence when existing asset has no ticker but maturity and lot match', () => {
		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction(),
			[makeCandidate({ ticker: null })],
			brokers,
			TODAY
		);

		const [row] = proposal.rows;
		expect(row.suggestedAssetId).toBe(10);
		expect(row.confidence).toBe('MEDIUM');
		expect(row.matchScore).toBe(80);
	});

	it('penalizes conflicting ticker or conflicting maturity date to prevent false matches', () => {
		const conflictingTicker = makeCandidate({ id: 20, ticker: 'CDB999' });
		const conflictingMaturity = makeCandidate({
			id: 21,
			ticker: null,
			maturityDate: toIsoDate('2030-01-15')
		});

		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction(),
			[conflictingTicker, conflictingMaturity],
			brokers,
			TODAY
		);

		expect(proposal.rows[0].suggestedAssetId).toBeNull();
		expect(proposal.rows[0].confidence).toBe('NONE');
	});

	it('uses greedy 1-to-1 assignment so two rows do not auto-collide onto the same asset', () => {
		const existing = makeCandidate({ id: 42, ticker: 'CDB001' });
		const exactRow = makeRow({ ticker: 'CDB001' });
		const weakerRow = makeRow({ ticker: null, ratePercent: 118 });

		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction({ positions: [weakerRow, exactRow] }),
			[existing],
			brokers,
			TODAY
		);

		expect(proposal.rows[1].suggestedAssetId).toBe(42);
		expect(proposal.rows[1].confidence).toBe('HIGH');
		expect(proposal.rows[0].suggestedAssetId).toBeNull();
		expect(proposal.rows[0].confidence).toBe('NONE');
	});

	it('matches per-row B3/multi-broker custodians accent-insensitively and falls back to todayIso per row', () => {
		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction({
				positions: [
					makeRow({ statementDate: null, brokerName: 'Itau' }),
					makeRow({ statementDate: '2026-12-06', brokerName: 'BTG Pactual' }),
					makeRow({ statementDate: '2026-12-07', brokerName: null })
				]
			}),
			[],
			brokers,
			TODAY
		);

		expect(proposal.rows[0].statementDate).toBe(TODAY);
		expect(proposal.rows[0].statementDateEstimated).toBe(true);
		expect(proposal.rows[0].suggestedBrokerId).toBe(2);

		expect(proposal.rows[1].statementDate).toBe('2026-12-06');
		expect(proposal.rows[1].statementDateEstimated).toBe(false);
		expect(proposal.rows[1].suggestedBrokerId).toBe(1);

		expect(proposal.rows[2].statementDate).toBe('2026-12-07');
		expect(proposal.rows[2].detectedBrokerName).toBeNull();
		expect(proposal.rows[2].suggestedBrokerId).toBeNull();
	});

	it('flags tax-regime warnings when IR disagrees with rfType default exemption', () => {
		const exemptWithIr = makeRow({
			rfType: 'LCI',
			irAmount: 150,
			grossValue: 11000
		});
		const taxableWithoutIr = makeRow({
			rfType: 'CDB',
			irAmount: 0,
			investedAmount: 10000,
			grossValue: 11500
		});

		const proposal = matchExtractedFixedIncomePositions(
			makeExtraction({ positions: [exemptWithIr, taxableWithoutIr] }),
			[],
			brokers,
			TODAY
		);

		expect(proposal.rows[0].inferredTaxRegime).toBe('EXEMPT');
		expect(proposal.rows[0].taxWarning).toContain('isento');
		expect(proposal.rows[1].inferredTaxRegime).toBe('REGRESSIVE_RF');
		expect(proposal.rows[1].taxWarning).toContain('IR zerado');
	});

	it('ignores null or zero extracted ratePercent during candidate scoring', () => {
		const candidateWithZero = makeCandidate({ ratePercent: 0 });
		const nullRateProposal = matchExtractedFixedIncomePositions(
			makeExtraction({ positions: [makeRow({ ratePercent: null })] }),
			[candidateWithZero],
			brokers,
			TODAY
		);
		const zeroRateProposal = matchExtractedFixedIncomePositions(
			makeExtraction({ positions: [makeRow({ ratePercent: 0 })] }),
			[candidateWithZero],
			brokers,
			TODAY
		);

		expect(nullRateProposal.rows[0].suggestedAssetId).toBe(10);
		expect(nullRateProposal.rows[0].matchReasons).not.toContain('Indexador e taxa compatíveis');
		expect(zeroRateProposal.rows[0].matchReasons).not.toContain('Indexador e taxa compatíveis');
	});
});
