import { z } from 'zod';
import { RECURRING_AMOUNT_MODES } from '#lib/bills/types';
import { participantsJsonSchema } from '#lib/server/bills/schemas';
import {
	optionalDecimal,
	optionalPositiveInt,
	optionalString,
	positiveInt,
	requiredEnum,
	requiredString
} from '#lib/server/forms';
import { ZERO } from '#lib/utils/decimal';

const participantsArraySchema = participantsJsonSchema({
	fieldLabel: 'participantes da conta fixa',
	emptyError: 'Selecione ao menos um participante para a conta fixa.',
	duplicateError: 'Participante duplicado na conta fixa.'
});

const dueDaySchema: z.ZodType<number> = z
	.union([z.string(), z.number()])
	.transform((raw, ctx): number => {
		const num = Number(String(raw).trim());
		if (!Number.isInteger(num) || num < 1 || num > 31) {
			ctx.addIssue('O dia de vencimento deve ser um inteiro entre 1 e 31.');
			return z.NEVER;
		}
		return num;
	});

const templateBaseFields = {
	name: requiredString('Informe o nome da conta fixa.'),
	dueDay: dueDaySchema,
	amountMode: requiredEnum(RECURRING_AMOUNT_MODES, 'Selecione o modo de valor.'),
	defaultAmount: optionalDecimal('Valor padrão'),
	paymentMethodId: optionalPositiveInt,
	paidByMemberId: positiveInt,
	participantsJson: participantsArraySchema,
	notes: optionalString
};

export const createTemplateSchema = z
	.object(templateBaseFields)
	.refine((data) => data.amountMode === 'VARIABLE' || Boolean(data.defaultAmount?.gt(ZERO)), {
		error: 'Informe um valor padrão maior que zero para contas de valor fixo.'
	});

export const updateTemplateSchema = z
	.object({
		id: positiveInt,
		...templateBaseFields
	})
	.refine((data) => data.amountMode === 'VARIABLE' || Boolean(data.defaultAmount?.gt(ZERO)), {
		error: 'Informe um valor padrão maior que zero para contas de valor fixo.'
	});

export const deleteTemplateSchema = z.object({
	id: positiveInt
});
