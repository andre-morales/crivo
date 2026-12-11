import type Decimal from 'decimal.js';
import { z } from 'zod';
import { parseDecimalInput } from '#lib/utils/decimal';
import { type IsoDate, toIsoDate } from '#lib/utils/date';

export type FormParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Parse a `FormData` payload with a Zod schema, throwing the first validation
 * error message on failure.
 */
export function parseFormSchema<T extends z.ZodType>(schema: T, formData: FormData): z.output<T> {
	const result = safeParseFormSchema(schema, formData);
	if (!result.ok) {
		throw new Error(result.error);
	}
	return result.data;
}

/**
 * Parse a `FormData` payload with a Zod schema and return a discriminated result
 * containing either the parsed data or the first Portuguese validation error message.
 */
export function safeParseFormSchema<T extends z.ZodType>(
	schema: T,
	formData: FormData
): FormParseResult<z.output<T>> {
	const result = schema.safeParse(formDataToRecord(formData));
	if (!result.success) {
		return {
			ok: false,
			error: result.error.issues[0]?.message ?? 'Dados de formulário inválidos.'
		};
	}
	return { ok: true, data: result.data };
}

/**
 * Zod schema for a positive integer ID.
 */
export const positiveInt: z.ZodType<number> = z.coerce.number().int().positive();

/**
 * Build a Zod schema for a required non-empty trimmed string.
 */
export function requiredString(message: string): z.ZodType<string> {
	return trimmedInput().pipe(z.string().min(1, message));
}

/**
 * Zod schema for an optional trimmed string that normalizes blank values to `null`.
 */
export const optionalString = trimmedInput().transform((value) =>
	value.length > 0 ? value : null
);

/**
 * Zod schema for an optional positive integer ID (returns `null` when blank or invalid).
 */
export const optionalPositiveInt: z.ZodType<number | null> = positiveInt.nullable().catch(null);

/**
 * Zod schema for an optional non-negative integer (returns `null` when blank or invalid).
 */
export const optionalNonNegativeInt: z.ZodType<number | null> = optionalString.pipe(
	z.string().transform(Number).pipe(z.number().int().nonnegative()).nullable().catch(null)
);

/**
 * Build a Zod schema for a required `Decimal` field (accepting pt-BR comma decimals).
 */
export function requiredDecimal(label: string): z.ZodType<Decimal> {
	return requiredString(`Informe um valor válido para ${label}.`).pipe(decimal(label));
}

/**
 * Build a Zod schema for an optional `Decimal` field (accepting pt-BR comma decimals).
 */
export function optionalDecimal(label: string): z.ZodType<Decimal | null> {
	return optionalString.pipe(decimal(label).nullable());
}

/**
 * Build a Zod schema for a required ISO date (`YYYY-MM-DD`).
 */
export function requiredIsoDate(label: string): z.ZodType<IsoDate> {
	return requiredString(`Informe uma data válida para ${label}.`).pipe(isoDate(label));
}

/**
 * Build a Zod schema for an optional ISO date (`YYYY-MM-DD`).
 */
export function optionalIsoDate(label: string): z.ZodType<IsoDate | null> {
	return optionalString.pipe(isoDate(label).nullable());
}

/**
 * Build a Zod schema for a trimmed enum tuple with a custom error message.
 */
export function requiredEnum<T extends readonly [string, ...string[]]>(
	values: T,
	message: string
): z.ZodType<T[number]> {
	return trimmedInput().pipe(z.enum(values, { error: message }));
}

/**
 * Parse a JSON-encoded hidden form field safely.
 */
export function parseJsonField(label: string): z.ZodType {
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
 * Parse a required string or number decimal field from JSON payloads (accepting pt-BR comma decimals).
 */
export function jsonRequiredDecimal(label: string): z.ZodType<Decimal> {
	return z.union([z.string(), z.number()]).transform((raw, ctx) => {
		const trimmed = String(raw).trim();
		if (trimmed.length === 0) {
			ctx.addIssue(`Informe um valor válido para ${label}.`);
			return z.NEVER;
		}
		return parseDecimalOrAddIssue(trimmed, label, ctx);
	});
}

/**
 * Parse an optional string or null decimal field from JSON payloads (accepting pt-BR comma decimals).
 */
export function jsonOptionalDecimal(label: string): z.ZodType<Decimal | null> {
	return z.union([z.string(), z.null()]).transform((raw, ctx) => {
		if (raw === null || raw.trim().length === 0) {
			return null;
		}
		return parseDecimalOrAddIssue(raw, label, ctx);
	});
}

/**
 * Type guard verifying a form string belongs to a readonly enum list.
 */
export function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
	return (list as readonly string[]).includes(value);
}

/**
 * Coerce any raw form input into a trimmed string (files and missing values become `""`).
 */
function trimmedInput(): z.ZodType<string> {
	return z.preprocess((value) => (typeof value === 'string' ? value.trim() : ''), z.string());
}

/**
 * Convert `FormData` into a plain string record for Zod validation.
 */
function formDataToRecord(formData: FormData): Record<string, string> {
	const record: Record<string, string> = {};
	for (const [key, value] of formData.entries()) {
		if (typeof value === 'string') {
			record[key] = value.trim();
		}
	}
	return record;
}

/**
 * Parse a non-empty string into a `Decimal` (accepting pt-BR comma decimals) or attach a Zod issue.
 */
function decimal(label: string) {
	return z.string().transform((raw, ctx) => parseDecimalOrAddIssue(raw, label, ctx));
}

/**
 * Convert a raw pt-BR decimal string into `Decimal`, or record a Zod validation issue.
 */
function parseDecimalOrAddIssue(raw: string, label: string, ctx: z.RefinementCtx): Decimal {
	try {
		return parseDecimalInput(raw);
	} catch {
		const normalized = raw.trim().replace(',', '.');
		ctx.addIssue(`Valor numérico inválido para ${label}: "${normalized}".`);
		return z.NEVER;
	}
}

/**
 * Validate a non-empty `YYYY-MM-DD` calendar date string.
 */
function isoDate(label: string) {
	return z.iso
		.date({
			error: (iss) =>
				`Data inválida para ${label}: "${typeof iss.input === 'string' ? iss.input : ''}".`
		})
		.transform(toIsoDate);
}
