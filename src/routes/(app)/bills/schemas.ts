import { z } from 'zod';
import { BILL_ENTRY_KINDS, BILL_SPLIT_SCOPES } from '#lib/bills/types';
import { toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { incomeCapPercentSchema, participantsJsonSchema } from '#lib/server/bills/schemas';
import {
	jsonOptionalDecimal,
	optionalPositiveInt,
	optionalString,
	parseJsonField,
	positiveInt,
	requiredDecimal,
	requiredEnum,
	requiredIsoDate,
	requiredString
} from '#lib/server/forms';
import { ZERO } from '#lib/utils/decimal';

export const openCycleSchema = z.object({
	referenceMonth: requiredYearMonth('Mês de referência'),
	notes: optionalString
});

const cycleMemberItemSchema = z.object({
	memberId: positiveInt,
	income: jsonOptionalDecimal('Renda no mês').refine((value) => !value?.isNegative(), {
		error: 'Renda no mês não pode ser negativa.'
	}),
	incomeCapPercent: incomeCapPercentSchema(jsonOptionalDecimal('Teto de renda (%)')),
	participates: z.boolean()
});

export const saveCycleMembersSchema = z.object({
	cycleId: positiveInt,
	membersJson: parseJsonField('configuração de participantes').pipe(
		z.array(cycleMemberItemSchema).min(1, 'Nenhum participante enviado.')
	)
});

const participantsArraySchema = participantsJsonSchema({
	fieldLabel: 'participantes do lançamento',
	emptyError: 'Selecione ao menos um participante para o lançamento.',
	duplicateError: 'Participante duplicado no lançamento.'
});

const entryBaseFields = {
	kind: requiredEnum(BILL_ENTRY_KINDS, 'Selecione um tipo de lançamento válido.'),
	splitScope: requiredEnum(BILL_SPLIT_SCOPES, 'Selecione um tipo de divisão válido.'),
	description: requiredString('Informe a descrição do lançamento.'),
	date: requiredIsoDate('Data'),
	amount: requiredDecimal('Valor').refine((value) => value.gt(ZERO), {
		error: 'O valor deve ser maior que zero.'
	}),
	paymentMethodId: optionalPositiveInt,
	paidByMemberId: positiveInt,
	participantsJson: participantsArraySchema,
	notes: optionalString
};

export const createEntrySchema = z
	.object({
		referenceMonth: requiredYearMonth('Mês de referência'),
		installmentCount: optionalInstallmentCount(),
		firstReferenceMonth: optionalYearMonth('1ª fatura'),
		...entryBaseFields
	})
	.refine((data) => data.installmentCount === 1 || data.kind === 'EXPENSE', {
		error: 'Parcelamento está disponível apenas para despesas.'
	});

export const updateEntrySchema = z.object({
	id: positiveInt,
	...entryBaseFields
});

export const confirmEntrySchema = z.object({
	id: positiveInt,
	amount: requiredDecimal('Valor').refine((value) => value.gt(ZERO), {
		error: 'O valor confirmado deve ser maior que zero.'
	})
});

export const syncCycleMonthSchema = z.object({
	referenceMonth: requiredYearMonth('Mês de referência')
});

export const closeCycleSchema = z.object({
	cycleId: positiveInt,
	closedDate: requiredIsoDate('Data de fechamento'),
	notes: optionalString
});

/**
 * Validate and brand an optional `YYYY-MM` reference month string (empty returns `null`).
 */
function optionalYearMonth(label: string): z.ZodType<YearMonth | null> {
	return optionalString.transform((raw, ctx): YearMonth | null => {
		if (raw === null) {
			return null;
		}
		try {
			return toYearMonth(raw);
		} catch {
			ctx.addIssue(`Mês inválido para ${label}: "${raw}". Use AAAA-MM.`);
			return z.NEVER;
		}
	});
}

/**
 * Parse an optional installment count (`1..60`), defaulting to `1` when omitted or blank.
 */
function optionalInstallmentCount(): z.ZodType<number> {
	return optionalString.transform((raw, ctx): number => {
		if (raw === null) {
			return 1;
		}
		const num = Number(raw);
		if (!Number.isInteger(num) || num < 1 || num > 60) {
			ctx.addIssue('A quantidade de parcelas deve ser um número inteiro entre 1 e 60.');
			return z.NEVER;
		}
		return num;
	});
}

/**
 * Validate and brand a `YYYY-MM` reference month string.
 */
function requiredYearMonth(label: string): z.ZodType<YearMonth> {
	return requiredString(`Informe ${label}.`).transform((raw, ctx) => {
		try {
			return toYearMonth(raw);
		} catch {
			ctx.addIssue(`Mês inválido para ${label}: "${raw}". Use AAAA-MM.`);
			return z.NEVER;
		}
	});
}
