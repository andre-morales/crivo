import { describe, expect, it } from 'vitest';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { safeParseFormSchema } from '#lib/server/forms';
import { marketBenchmarkSymbolSchema } from './schemas';

/**
 * Build FormData with a `symbol` entry for schema validation tests.
 */
function formWithSymbol(symbol: string): FormData {
	const fd = new FormData();
	fd.set('symbol', symbol);
	return fd;
}

describe('marketBenchmarkSymbolSchema', () => {
	it('normalizes whitespace and uppercases valid symbols into branded MarketBenchmarkId', () => {
		const parsed = safeParseFormSchema(marketBenchmarkSymbolSchema, formWithSymbol('  imab11.sa '));
		expect(parsed).toEqual({ ok: true, data: { symbol: toMarketBenchmarkId('IMAB11.SA') } });

		const caretParsed = safeParseFormSchema(marketBenchmarkSymbolSchema, formWithSymbol('^bvsp'));
		expect(caretParsed).toEqual({ ok: true, data: { symbol: toMarketBenchmarkId('^BVSP') } });
	});

	it('rejects blank and whitespace-containing symbols with pt-BR messages', () => {
		const blank = safeParseFormSchema(marketBenchmarkSymbolSchema, formWithSymbol('   '));
		expect(blank).toEqual({
			ok: false,
			error: 'Informe o símbolo do benchmark (ex: IMAB11.SA).'
		});

		const spaced = safeParseFormSchema(marketBenchmarkSymbolSchema, formWithSymbol('IMAB 11.SA'));
		expect(spaced).toEqual({
			ok: false,
			error: 'Símbolo inválido. Use apenas caracteres sem espaços (ex: IMAB11.SA, ^GSPC).'
		});
	});
});
