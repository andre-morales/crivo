import type Decimal from 'decimal.js';
import { z } from 'zod';
import { ZERO } from '#lib/finance/decimal';
import {
	optionalString,
	parseFormSchema,
	requiredDecimal,
	requiredIsoDate
} from '#lib/server/forms';
import type { IsoDate } from '#lib/utils/date';

interface ParsedMarketValuation {
	date: IsoDate;
	unitPrice: Decimal;
	notes: string | null;
}

/**
 * Parse and validate a manual market quote / PU valuation form.
 */
export function parseMarketValuationForm(formData: FormData): ParsedMarketValuation {
	return parseFormSchema(marketValuationSchema, formData);
}

const marketValuationSchema: z.ZodType<ParsedMarketValuation> = z
	.object({
		date: requiredIsoDate('Data da marcação'),
		unitPrice: requiredDecimal('Cotação / PU de mercado').refine(
			(value) => value.gt(ZERO),
			'A cotação / PU de mercado deve ser maior que zero.'
		),
		notes: optionalString
	})
	.transform((data) => ({
		date: data.date,
		unitPrice: data.unitPrice.toDecimalPlaces(8),
		notes: data.notes
	}));
