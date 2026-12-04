import { z } from 'zod';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import type { MarketBenchmarkId } from '#lib/finance/interfaces';
import { requiredString } from '#lib/server/forms';

export const marketBenchmarkSymbolSchema = z.object({
	symbol: marketBenchmarkSymbolField()
});

/**
 * Validate and brand a Yahoo Finance / external benchmark symbol (trimmed, uppercase, no whitespace).
 */
function marketBenchmarkSymbolField(): z.ZodType<MarketBenchmarkId> {
	return requiredString('Informe o símbolo do benchmark (ex: IMAB11.SA).').transform((raw, ctx) => {
		try {
			return toMarketBenchmarkId(raw);
		} catch {
			ctx.addIssue('Símbolo inválido. Use apenas caracteres sem espaços (ex: IMAB11.SA, ^GSPC).');
			return z.NEVER;
		}
	});
}
