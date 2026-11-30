import { describe, expect, it } from 'vitest';
import { parseMarketValuationForm } from '#lib/server/portfolio/schemas/valuations';

function makeForm(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('parseMarketValuationForm', () => {
	it('parses valid pt-BR PU and rejects non-positive values', () => {
		const ok = parseMarketValuationForm(
			makeForm({ date: '2025-06-01', unitPrice: '42,75', notes: ' Fechamento ' })
		);
		expect(ok.date).toBe('2025-06-01');
		expect(ok.unitPrice.toFixed()).toBe('42.75');
		expect(ok.notes).toBe('Fechamento');

		expect(() =>
			parseMarketValuationForm(makeForm({ date: '2025-06-01', unitPrice: '0' }))
		).toThrow('A cotação / PU de mercado deve ser maior que zero.');
	});
});
