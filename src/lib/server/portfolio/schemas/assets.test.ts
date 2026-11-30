import { describe, expect, it } from 'vitest';
import {
	parseAssetClassForm,
	parseFixedIncomeAssetForm,
	parseNonRfAssetForm
} from '#lib/server/portfolio/schemas/assets';

function makeForm(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('parseAssetClassForm', () => {
	it('defaults to RENDA_FIXA when assetClass is omitted or blank', () => {
		expect(parseAssetClassForm(makeForm({}))).toBe('RENDA_FIXA');
		expect(parseAssetClassForm(makeForm({ assetClass: '   ' }))).toBe('RENDA_FIXA');
	});

	it('rejects unknown asset classes', () => {
		expect(() => parseAssetClassForm(makeForm({ assetClass: 'CRYPTO' }))).toThrow(
			'Selecione uma classe de ativo válida.'
		);
	});
});

describe('parseNonRfAssetForm', () => {
	it('uppercases ticker for exchange-traded classes and preserves FUNDO names', () => {
		const acao = parseNonRfAssetForm(
			'ACAO',
			makeForm({ name: 'Petrobras', ticker: ' petr4 ', brokerId: '2' })
		);
		expect(acao.ticker).toBe('PETR4');
		expect(acao.brokerId).toBe(2);
		expect(acao.taxRegime).toBe('EQUITY');

		const fundo = parseNonRfAssetForm(
			'FUNDO',
			makeForm({ name: 'Fundo Alpha', ticker: 'AlphaFIM' })
		);
		expect(fundo.ticker).toBe('AlphaFIM');
		expect(fundo.taxRegime).toBe('FUND_LONG');
	});

	it('throws when name is missing', () => {
		expect(() => parseNonRfAssetForm('FII', makeForm({ name: '  ' }))).toThrow(
			'Informe o nome do ativo.'
		);
	});
});

describe('parseFixedIncomeAssetForm', () => {
	const validBase = {
		name: 'CDB Banco X',
		rfType: 'CDB',
		indexer: 'CDI_PCT',
		ratePercent: '110,5',
		issueDate: '2025-01-10',
		maturityDate: '2027-01-10',
		anniversaryDay: '15',
		indexLagMonths: '2'
	};

	it('parses pt-BR decimals and clears anniversaryDay unless indexer is IPCA_PLUS', () => {
		const cdi = parseFixedIncomeAssetForm(makeForm(validBase));
		expect(cdi.rate.toFixed()).toBe('1.105');
		expect(cdi.anniversaryDay).toBeNull();
		expect(cdi.indexLagMonths).toBe(2);

		const ipca = parseFixedIncomeAssetForm(
			makeForm({ ...validBase, indexer: 'IPCA_PLUS', ratePercent: '6,25' })
		);
		expect(ipca.rate.toFixed()).toBe('0.0625');
		expect(ipca.anniversaryDay).toBe(15);
	});

	it('rejects maturityDate earlier than issueDate', () => {
		expect(() =>
			parseFixedIncomeAssetForm(
				makeForm({ ...validBase, issueDate: '2026-05-01', maturityDate: '2026-04-01' })
			)
		).toThrow('A data de vencimento deve ser posterior à data de emissão.');
	});

	it('rejects invalid anniversaryDay and out-of-range indexLagMonths', () => {
		expect(() =>
			parseFixedIncomeAssetForm(makeForm({ ...validBase, anniversaryDay: '32' }))
		).toThrow('O dia de aniversário deve ser um número inteiro entre 1 e 31.');

		expect(() =>
			parseFixedIncomeAssetForm(makeForm({ ...validBase, indexLagMonths: '7' }))
		).toThrow('A defasagem IPCA deve ser entre 0 e 6 meses.');
	});
});
