import type Decimal from 'decimal.js';
import { z } from 'zod';
import { d, HUNDRED } from '#lib/finance/decimal';
import type { IndexName } from '#lib/finance/interfaces';
import { optionalString, requiredDecimal, requiredString } from '#lib/server/forms';

export const brokerFormSchema = z.object({
	name: requiredString('Informe o nome da corretora.'),
	notes: optionalString
});

export const assumptionsFormSchema = z.object({
	CDI: assumptionRateSchema('CDI'),
	SELIC: assumptionRateSchema('SELIC'),
	IPCA: assumptionRateSchema('IPCA')
});

/**
 * Build a Zod schema validating an annual assumption rate (%) for an index and normalizing it to a decimal fraction.
 */
function assumptionRateSchema(indexName: IndexName): z.ZodType<Decimal> {
	return requiredDecimal(indexName)
		.transform((value) => value.div(HUNDRED))
		.refine(
			(fraction) => !fraction.isNegative() && fraction.lte(d('5')),
			`Taxa fora do intervalo esperado para ${indexName}.`
		)
		.transform((fraction) => fraction.toDecimalPlaces(6));
}
