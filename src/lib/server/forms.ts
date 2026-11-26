import type Decimal from 'decimal.js';
import { parseIsoDate } from '#lib/utils/date';
import { d } from '#lib/finance/decimal';

/**
 * Extract a trimmed string field from FormData (returns empty string if absent).
 */
export function getTrimmedString(formData: FormData, key: string): string {
	const value = formData.get(key);
	return typeof value === 'string' ? value.trim() : '';
}

/**
 * Extract an optional trimmed string field from FormData (returns null if blank).
 */
export function getOptionalString(formData: FormData, key: string): string | null {
	const value = getTrimmedString(formData, key);
	return value.length > 0 ? value : null;
}

/**
 * Parse a positive integer ID from FormData, returning null if absent or invalid.
 */
export function getPositiveInt(formData: FormData, key: string): number | null {
	const raw = getTrimmedString(formData, key);
	if (!raw) return null;
	const parsed = Number(raw);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Parse a non-negative integer from FormData, returning null if absent or invalid.
 */
export function getNonNegativeInt(formData: FormData, key: string): number | null {
	const raw = getTrimmedString(formData, key);
	if (!raw) return null;
	const parsed = Number(raw);
	return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Parse an optional decimal field from FormData (accepting pt-BR comma decimals).
 * Returns null if the field is blank, or throws an Error if malformed.
 */
export function parseOptionalDecimal(
	formData: FormData,
	key: string,
	label: string
): Decimal | null {
	const raw = getTrimmedString(formData, key).replace(',', '.');
	if (!raw) return null;
	try {
		return d(raw);
	} catch {
		throw new Error(`Valor numérico inválido para ${label}: "${raw}".`);
	}
}

/**
 * Parse a required decimal field from FormData (accepting pt-BR comma decimals).
 */
export function parseRequiredDecimal(formData: FormData, key: string, label: string): Decimal {
	const value = parseOptionalDecimal(formData, key, label);
	if (!value) {
		throw new Error(`Informe um valor válido para ${label}.`);
	}
	return value;
}

/**
 * Parse an optional ISO date (YYYY-MM-DD) from FormData.
 * Returns null if blank, or throws an Error if invalid.
 */
export function parseOptionalIsoDate(
	formData: FormData,
	key: string,
	label: string
): string | null {
	const raw = getTrimmedString(formData, key);
	if (!raw) return null;
	try {
		parseIsoDate(raw);
		return raw;
	} catch {
		throw new Error(`Data inválida para ${label}: "${raw}".`);
	}
}

/**
 * Parse a required ISO date (YYYY-MM-DD) from FormData.
 */
export function parseRequiredIsoDate(formData: FormData, key: string, label: string): string {
	const value = parseOptionalIsoDate(formData, key, label);
	if (!value) {
		throw new Error(`Informe uma data válida para ${label}.`);
	}
	return value;
}
