import { describe, expect, it } from 'vitest';
import { parseTransactionForm } from '#lib/server/portfolio/schemas/transactions';

function makeForm(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('parseTransactionForm', () => {
	it('derives grossAmount from quantity * unitPrice on BUY and captures Renda Fixa contractedRate', () => {
		const parsed = parseTransactionForm(
			10,
			'RENDA_FIXA',
			makeForm({
				type: 'BUY',
				date: '2025-02-01',
				quantity: '2',
				unitPrice: '1000,50',
				contractedRatePercent: '112,5'
			})
		);
		expect(parsed.grossAmount.toFixed()).toBe('2001');
		expect(parsed.unitPrice?.toFixed()).toBe('1000.5');
		expect(parsed.contractedRate?.toFixed()).toBe('1.125');
	});

	it('handles SPLIT and COME_COTAS branches with dedicated validations', () => {
		const split = parseTransactionForm(
			3,
			'ACAO',
			makeForm({ type: 'SPLIT', date: '2025-03-01', splitRatio: '2' })
		);
		expect(split.splitRatio?.toFixed()).toBe('2');
		expect(split.grossAmount.toFixed()).toBe('0');

		const comeCotas = parseTransactionForm(
			4,
			'FUNDO',
			makeForm({ type: 'COME_COTAS', date: '2025-05-31', quantity: '1,25', taxAmount: '150' })
		);
		expect(comeCotas.quantity?.toFixed()).toBe('1.25');
		expect(comeCotas.taxAmount.toFixed()).toBe('150');
	});

	it('rejects transaction types disallowed for the asset class', () => {
		expect(() =>
			parseTransactionForm(1, 'RENDA_FIXA', makeForm({ type: 'SPLIT', date: '2025-03-01' }))
		).toThrow('Tipo de lançamento inválido para esta classe de ativo.');
	});
});
