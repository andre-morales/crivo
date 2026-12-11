/**
 * Shared Zod form schemas reused across bills routes (participants JSON, income caps, active toggles).
 */
import type Decimal from 'decimal.js';
import { z } from 'zod';
import type { WeightedParticipant } from '#lib/bills/types';
import { jsonRequiredDecimal, parseJsonField, positiveInt } from '#lib/server/forms';
import { HUNDRED, ZERO } from '#lib/utils/decimal';

const participantItemSchema = z.object({
	memberId: positiveInt,
	weight: jsonRequiredDecimal('Peso do participante').refine((value) => value.gt(ZERO), {
		error: 'O peso de cada participante deve ser maior que zero.'
	})
});

/**
 * Shared schema for toggling `active` (`"true"` | `"false"`) on a tenant-owned bills entity.
 */
export const toggleActiveSchema = z.object({
	id: positiveInt,
	active: z.enum(['true', 'false']).transform((value) => value === 'true')
});

/**
 * Build a Zod schema validating a JSON-encoded non-empty list of unique weighted participants.
 */
export function participantsJsonSchema(params: {
	fieldLabel: string;
	emptyError: string;
	duplicateError: string;
}): z.ZodType<WeightedParticipant[]> {
	return parseJsonField(params.fieldLabel).pipe(
		z
			.array(participantItemSchema)
			.min(1, params.emptyError)
			.refine((items) => new Set(items.map((item) => item.memberId)).size === items.length, {
				error: params.duplicateError
			})
	);
}

/**
 * Wrap an optional percentage `Decimal` schema with `(0, 100]` validation and conversion to a decimal fraction.
 */
export function incomeCapPercentSchema(base: z.ZodType<Decimal | null>): z.ZodType<Decimal | null> {
	return base
		.refine((value) => value === null || (value.gt(ZERO) && value.lte(HUNDRED)), {
			error: 'Teto de renda deve ser maior que 0% e no máximo 100%.'
		})
		.transform((value) => (value === null ? null : value.div(HUNDRED)));
}
