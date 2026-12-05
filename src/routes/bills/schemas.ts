import type Decimal from 'decimal.js';
import { z } from 'zod';
import { BILL_ENTRY_KINDS, BILL_SPLIT_SCOPES } from '#lib/bills/types';
import { toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { d, HUNDRED, ZERO } from '#lib/finance/decimal';
import {
	optionalPositiveInt,
	optionalString,
	positiveInt,
	requiredDecimal,
	requiredEnum,
	requiredIsoDate,
	requiredString
} from '#lib/server/forms';

export const openCycleSchema = z.object({
	referenceMonth: requiredYearMonth('Mês de referência'),
	notes: optionalString
});

const cycleMemberItemSchema = z.object({
	memberId: positiveInt,
	income: jsonOptionalDecimal('Renda no mês').refine((value) => !value?.isNegative(), {
		error: 'Renda no mês não pode ser negativa.'
	}),
	incomeCapPercent: jsonOptionalDecimal('Teto de renda (%)')
		.refine((value) => value === null || (value.gt(ZERO) && value.lte(HUNDRED)), {
			error: 'Teto de renda deve ser maior que 0% e no máximo 100%.'
		})
		.transform((value) => (value === null ? null : value.div(HUNDRED))),
	participates: z.boolean()
});

export const saveCycleMembersSchema = z.object({
	cycleId: positiveInt,
	membersJson: parseJsonField('configuração de participantes').pipe(
		z.array(cycleMemberItemSchema).min(1, 'Nenhum participante enviado.')
	)
});

const participantItemSchema = z.object({
	memberId: positiveInt,
	weight: jsonRequiredDecimal('Peso do participante').refine((value) => value.gt(ZERO), {
		error: 'O peso de cada participante deve ser maior que zero.'
	})
});

const participantsArraySchema = parseJsonField('participantes do lançamento').pipe(
	z
		.array(participantItemSchema)
		.min(1, 'Selecione ao menos um participante para o lançamento.')
		.refine((items) => new Set(items.map((item) => item.memberId)).size === items.length, {
			error: 'Participante duplicado no lançamento.'
		})
);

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
	.refine((data) => data.kind === 'CASH_INFLOW' || data.paymentMethodId !== null, {
		error: 'Selecione um meio de pagamento para este lançamento.'
	})
	.refine((data) => data.installmentCount === 1 || data.kind === 'CARD_EXPENSE', {
		error: 'Compras parceladas estão disponíveis apenas para o tipo Cartão.'
	});

export const updateEntrySchema = z
	.object({
		id: positiveInt,
		...entryBaseFields
	})
	.refine((data) => data.kind === 'CASH_INFLOW' || data.paymentMethodId !== null, {
		error: 'Selecione um meio de pagamento para este lançamento.'
	});

export const confirmEntrySchema = z.object({
	id: positiveInt,
	amount: requiredDecimal('Valor').refine((value) => value.gt(ZERO), {
		error: 'O valor confirmado deve ser maior que zero.'
	})
});

export const syncRecurringSchema = z.object({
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
 * Parse an optional string/null decimal field from JSON payloads.
 */
function jsonOptionalDecimal(label: string): z.ZodType<Decimal | null> {
	return z.union([z.string(), z.null()]).transform((raw, ctx) => {
		if (raw === null) {
			return null;
		}
		const normalized = raw.trim().replace(',', '.');
		if (normalized.length === 0) {
			return null;
		}
		try {
			return d(normalized);
		} catch {
			ctx.addIssue(`Valor numérico inválido para ${label}: "${normalized}".`);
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
