import Decimal from 'decimal.js';

// Configure high precision for intermediate financial math (e.g. 252-day roots)
Decimal.set({
	precision: 28,
	rounding: Decimal.ROUND_HALF_UP
});

export type DecimalInput = Decimal.Value;

export type Serialized<T> = T extends Decimal
	? string
	: T extends ReadonlyArray<infer U>
		? Array<Serialized<U>>
		: T extends object
			? { [K in keyof T]: Serialized<T[K]> }
			: T;

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);
export const HUNDRED = new Decimal(100);

const brlFormatter = new Intl.NumberFormat('pt-BR', {
	style: 'currency',
	currency: 'BRL',
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

/**
 * Parse a decimal value safely from string, number, or Decimal.
 * Rejects empty/invalid values with a clear error.
 */
export function d(value: DecimalInput): Decimal {
	if (typeof value === 'string' && value.trim() === '') {
		throw new Error('Cannot parse empty string as Decimal');
	}
	return new Decimal(value);
}

/**
 * Parse an optional/nullable decimal value, returning ZERO when null/undefined/empty.
 */
export function dOrZero(value: DecimalInput | null | undefined): Decimal {
	if (value === null || value === undefined) return ZERO;
	if (typeof value === 'string' && value.trim() === '') return ZERO;
	return new Decimal(value);
}

/**
 * Sum an iterable of Decimal values.
 */
export function sum(values: Iterable<DecimalInput>): Decimal {
	let total = ZERO;
	for (const v of values) {
		total = total.plus(v);
	}
	return total;
}

/**
 * Clamp negative values to zero.
 */
export function maxZero(value: Decimal): Decimal {
	return value.isNegative() ? ZERO : value;
}

/**
 * Round a Decimal to 2 decimal places (standard BRL cents) using half-up.
 */
export function roundMoney(value: DecimalInput): Decimal {
	return d(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Serialize a Decimal for SQLite TEXT storage without scientific notation.
 */
export function toStorageString(value: DecimalInput, maxDecimals = 10): string {
	return d(value).toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * Recursively convert all Decimal instances in a value to exact decimal strings.
 */
export function serializeDecimals<T>(value: T): Serialized<T> {
	if (value instanceof Decimal) {
		return value.toFixed() as Serialized<T>;
	}
	if (Array.isArray(value)) {
		return value.map((item: unknown) => serializeDecimals(item)) as Serialized<T>;
	}
	if (value !== null && typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value)) {
			out[key] = serializeDecimals(entry);
		}
		return out as Serialized<T>;
	}
	return value as Serialized<T>;
}

/**
 * Return -1, 0, or 1 representing the sign of a decimal value (0 for null/undefined/blank).
 */
export function decimalSign(value: DecimalInput | null | undefined): -1 | 0 | 1 {
	if (value === null || value === undefined) return 0;
	if (typeof value === 'string' && value.trim() === '') return 0;
	const parsed = d(value);
	if (parsed.isZero()) return 0;
	return parsed.isNegative() ? -1 : 1;
}

/**
 * Format an arbitrary-precision quantity without trailing zeros or scientific notation.
 */
export function formatQuantity(value: DecimalInput, maxDecimals = 6): string {
	return d(value).toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * Format a Decimal as BRL currency (e.g., "R$ 1.234,56").
 * Float conversion happens strictly at the display boundary after rounding.
 */
export function formatBRL(value: DecimalInput): string {
	const rounded = roundMoney(value);
	return brlFormatter.format(rounded.toNumber());
}

/**
 * Format a decimal fraction rate as percentage (e.g., 0.075 -> "7,50%").
 */
export function formatPercent(rateFraction: DecimalInput, decimals = 2): string {
	const pct = d(rateFraction).times(HUNDRED).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
	const formatted = new Intl.NumberFormat('pt-BR', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	}).format(pct.toNumber());
	return `${formatted}%`;
}

/**
 * Format a Renda Fixa PU or quota price (defaults to 6 decimal places).
 */
export function formatPU(value: DecimalInput, decimals = 6): string {
	const rounded = d(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
	return new Intl.NumberFormat('pt-BR', {
		minimumFractionDigits: 2,
		maximumFractionDigits: decimals
	}).format(rounded.toNumber());
}
