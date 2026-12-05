import { z } from 'zod';
import { PAYMENT_METHOD_KINDS } from '#lib/bills/types';
import { HUNDRED, ONE, ZERO } from '#lib/finance/decimal';
import {
	optionalDecimal,
	optionalString,
	positiveInt,
	requiredEnum,
	requiredString
} from '#lib/server/forms';

const memberFields = {
	name: requiredString('Informe o nome do membro.'),
	defaultIncome: optionalDecimal('Renda padrão').refine((value) => !value?.isNegative(), {
		error: 'Renda padrão não pode ser negativa.'
	}),
	incomeCapPercent: optionalDecimal('Teto de renda (%)')
		.refine((value) => value === null || (value.gt(ZERO) && value.lte(HUNDRED)), {
			error: 'Teto de renda deve ser maior que 0% e no máximo 100%.'
		})
		.transform((value) => (value === null ? null : value.div(HUNDRED))),
	defaultWeight: optionalDecimal('Peso padrão')
		.refine((value) => value === null || value.gt(ZERO), {
			error: 'Peso padrão deve ser maior que zero.'
		})
		.transform((value) => value ?? ONE),
	notes: optionalString
};

export const memberFormSchema = z.object(memberFields);

export const updateMemberFormSchema = z.object({
	id: positiveInt,
	...memberFields
});

const paymentMethodFields = {
	name: requiredString('Informe o nome do meio de pagamento.'),
	kind: requiredEnum(PAYMENT_METHOD_KINDS, 'Selecione um tipo de meio de pagamento válido.'),
	ownerMemberId: positiveInt,
	closingDay: optionalDayOfMonth('Dia de fechamento'),
	dueDay: optionalDayOfMonth('Dia de vencimento'),
	notes: optionalString
};

export const paymentMethodFormSchema = z.object(paymentMethodFields);

export const updatePaymentMethodFormSchema = z.object({
	id: positiveInt,
	...paymentMethodFields
});

export const toggleActiveFormSchema = z.object({
	id: positiveInt,
	active: z.enum(['true', 'false']).transform((value) => value === 'true')
});

/**
 * Build a Zod schema for an optional calendar day-of-month (1..31) or `null` when blank.
 */
function optionalDayOfMonth(label: string): z.ZodType<number | null> {
	return optionalString.pipe(
		z
			.string()
			.regex(/^\d+$/, { error: `Dia inválido para ${label}.` })
			.transform(Number)
			.pipe(
				z
					.number()
					.int()
					.min(1, { error: `${label} deve ser entre 1 e 31.` })
					.max(31, { error: `${label} deve ser entre 1 e 31.` })
			)
			.nullable()
	);
}
