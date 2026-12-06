import type Decimal from 'decimal.js';
import { z } from 'zod';
import { RECURRING_AMOUNT_MODES } from '#lib/bills/types';
import { d, ZERO } from '#lib/finance/decimal';
import {
	optionalDecimal,
	optionalPositiveInt,
	optionalString,
	positiveInt,
	requiredEnum,
	requiredString
} from '#lib/server/forms';

const participantItemSchema = z.object({
	memberId: positiveInt,
	weight: jsonRequiredDecimal('Peso do participante').refine((value) => value.gt(ZERO), {
		error: 'O peso de cada participante deve ser maior que zero.'
	})
});

const participantsArraySchema = parseJsonField('participantes da conta fixa').pipe(
	z
		.array(participantItemSchema)
		.min(1, 'Selecione ao menos um participante para a conta fixa.')
		.refine((items) => new Set(items.map((item) => item.memberId)).size === items.length, {
			error: 'Participante duplicado na conta fixa.'
		})
);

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

export const toggleTemplateSchema = z.object({
	id: positiveInt,
	active: z.enum(['true', 'false']).transform((value) => value === 'true')
});

export const deleteTemplateSchema = z.object({
	id: positiveInt
});

/**
 * Parse a JSON-encoded hidden form field safely.
 */
function parseJsonField(label: string): z.ZodType {
	return z.string().transform((raw, ctx) => {
		try {
			return JSON.parse(raw) as unknown;
		} catch {
			ctx.addIssue(`Dados inválidos em ${label}.`);
			return z.NEVER;
		}
	});
}

/**
 * Parse a required string/number decimal field from JSON payloads.
 */
function jsonRequiredDecimal(label: string): z.ZodType<Decimal> {
	return z.union([z.string(), z.number()]).transform((raw, ctx) => {
		const normalized = String(raw).trim().replace(',', '.');
		if (normalized.length === 0) {
			ctx.addIssue(`Informe um valor válido para ${label}.`);
			return z.NEVER;
		}
		try {
			return d(normalized);
		} catch {
			ctx.addIssue(`Valor numérico inválido para ${label}: "${normalized}".`);
			return z.NEVER;
		}
	});
}
