import { z } from 'zod';
import { d, HUNDRED, toStorageString } from '#lib/finance/decimal';
import type { IndexName } from '#lib/server/db/schema';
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
 * Build a Zod schema validating an annual assumption rate (%) for an index and normalizing it to storage format.
 */
function assumptionRateSchema(indexName: IndexName): z.ZodType<string> {
	return requiredDecimal(indexName)
		.transform((value) => value.div(HUNDRED))
		.refine(
			(fraction) => !fraction.isNegative() && fraction.lte(d('5')),
			`Taxa fora do intervalo esperado para ${indexName}.`
		)
		.transform((fraction) => toStorageString(fraction, 6));
}
