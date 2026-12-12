import { describe, expect, it } from 'vitest';
import {
	confirmFixedIncomeImportSchema,
	FIXED_INCOME_IMPORT_JSON_SCHEMA,
	fixedIncomeStatementExtractionSchema
} from './fixed-income-import-schema';

describe('fixedIncomeStatementExtractionSchema', () => {
	it('parses a multi-broker Brazilian fixed-income extraction payload with per-row broker and date', () => {
		const parsed = fixedIncomeStatementExtractionSchema.parse({
			skippedNonRfCount: 3,
			positions: [
				{
					name: 'CDB Banco Master 120% CDI',
					rfType: 'CDB',
					ticker: 'CDB2260ABC',
					issuer: 'Banco Master',
					indexer: 'CDI_PCT',
					ratePercent: 120,
					buyDate: '2025-03-10',
					maturityDate: '2028-03-10',
					investedAmount: 15000.5,
					grossValue: 16890.12,
					irAmount: 330.68,
					netValue: 16559.44,
					marketValue: 16720.0,
					quantity: null,
					brokerName: 'BTG Pactual',
					statementDate: '2026-12-09'
				}
			]
		});

		expect(parsed.positions).toHaveLength(1);
		expect(parsed.positions[0].brokerName).toBe('BTG Pactual');
		expect(parsed.positions[0].statementDate).toBe('2026-12-09');
		expect(parsed.positions[0].marketValue).toBe(16720);
	});

	it('rejects invalid dates, unsupported indexers, or non-positive invested amounts', () => {
		const bad = fixedIncomeStatementExtractionSchema.safeParse({
			skippedNonRfCount: 0,
			positions: [
				{
					name: 'CDB Inválido',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'IGPM_PLUS',
					ratePercent: -1,
					buyDate: '2025-01-01',
					maturityDate: null,
					investedAmount: 0,
					grossValue: null,
					irAmount: null,
					netValue: null,
					marketValue: null,
					quantity: null,
					brokerName: null,
					statementDate: '09/12/2026'
				}
			]
		});

		expect(bad.success).toBe(false);
	});

	it('exports a valid JSON Schema object with per-row brokerName and statementDate', () => {
		expect(FIXED_INCOME_IMPORT_JSON_SCHEMA.type).toBe('object');
		const props = FIXED_INCOME_IMPORT_JSON_SCHEMA.properties as Record<string, unknown>;
		expect(Object.keys(props)).toEqual(expect.arrayContaining(['skippedNonRfCount', 'positions']));
		expect(props).not.toHaveProperty('statementDate');
		expect(props).not.toHaveProperty('brokerName');
		const positionsSchema = props.positions as {
			type: string;
			items: { properties: Record<string, { description?: string }> };
		};
		expect(positionsSchema.type).toBe('array');
		expect(positionsSchema.items.properties.marketValue.description).toContain('Valor de mercado');
		expect(positionsSchema.items.properties.ticker.description).toContain('Código');
		expect(positionsSchema.items.properties.brokerName.description).toContain('B3');
		expect(positionsSchema.items.properties.statementDate.description).toContain('YYYY-MM-DD');
	});

	it('accepts nullable ratePercent, brokerName, and statementDate when omitted by a statement', () => {
		const parsed = fixedIncomeStatementExtractionSchema.parse({
			skippedNonRfCount: 0,
			positions: [
				{
					name: 'CRI MRV E4 S442',
					rfType: 'CRI',
					ticker: '22B0006022',
					issuer: 'MRV',
					indexer: 'IPCA_PLUS',
					ratePercent: null,
					buyDate: '2025-02-01',
					maturityDate: '2030-02-01',
					investedAmount: 1175.01,
					grossValue: 1180.12,
					irAmount: 0,
					netValue: 1180.12,
					marketValue: 1180.12,
					quantity: null,
					brokerName: null,
					statementDate: null
				}
			]
		});

		expect(parsed.positions[0].ratePercent).toBeNull();
		expect(parsed.positions[0].brokerName).toBeNull();
		expect(parsed.positions[0].statementDate).toBeNull();
	});
});

describe('confirmFixedIncomeImportSchema', () => {
	const baseRow = {
		included: true,
		targetAssetId: null as number | null,
		statementDate: '2026-12-09',
		brokerId: null as number | null,
		name: 'CDB Banco X',
		rfType: 'CDB' as const,
		ticker: null,
		issuer: null,
		indexer: 'CDI_PCT' as const,
		ratePercent: 110 as number | null,
		buyDate: '2025-01-10',
		maturityDate: null,
		investedAmount: 1000,
		marketValue: 1050,
		quantity: null
	};

	it('requires non-null ratePercent for included new assets, but allows null for existing assets', () => {
		const missingOnNew = confirmFixedIncomeImportSchema.safeParse({
			rows: [{ ...baseRow, targetAssetId: null, ratePercent: null }]
		});
		expect(missingOnNew.success).toBe(false);

		const missingOnExisting = confirmFixedIncomeImportSchema.safeParse({
			rows: [{ ...baseRow, targetAssetId: 42, ratePercent: null }]
		});
		expect(missingOnExisting.success).toBe(true);

		const missingOnExcludedNew = confirmFixedIncomeImportSchema.safeParse({
			rows: [{ ...baseRow, included: false, targetAssetId: null, ratePercent: null }]
		});
		expect(missingOnExcludedNew.success).toBe(true);
	});

	it('accepts distinct per-row statementDates and brokerIds and rejects invalid row dates', () => {
		const multiRow = confirmFixedIncomeImportSchema.safeParse({
			rows: [
				{ ...baseRow, statementDate: '2026-12-09', brokerId: 1 },
				{ ...baseRow, statementDate: '2026-12-10', brokerId: 2 }
			]
		});
		expect(multiRow.success).toBe(true);

		const badRowDate = confirmFixedIncomeImportSchema.safeParse({
			rows: [{ ...baseRow, statementDate: '2026-02-31' }]
		});
		expect(badRowDate.success).toBe(false);
	});

	it('rejects duplicate targetAssetId among included rows while allowing it on excluded rows', () => {
		const duplicateIncluded = confirmFixedIncomeImportSchema.safeParse({
			rows: [
				{ ...baseRow, targetAssetId: 10 },
				{ ...baseRow, targetAssetId: 10 }
			]
		});
		expect(duplicateIncluded.success).toBe(false);

		const duplicateWithExcluded = confirmFixedIncomeImportSchema.safeParse({
			rows: [
				{ ...baseRow, included: true, targetAssetId: 10 },
				{ ...baseRow, included: false, targetAssetId: 10 }
			]
		});
		expect(duplicateWithExcluded.success).toBe(true);
	});
});
