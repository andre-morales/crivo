import Decimal from 'decimal.js';

// Configure high precision for intermediate financial math (e.g. 252-day roots)
Decimal.set({
	precision: 28,
	rounding: Decimal.ROUND_HALF_UP
});

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);
export const HUNDRED = new Decimal(100);

const brlFormatter = new Intl.NumberFormat('pt-BR', {
	style: 'currency',
	currency: 'BRL',
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

const brDecimal2Formatter = new Intl.NumberFormat('pt-BR', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

export const decimalTransport = {
	encode: (value: unknown): string | false => value instanceof Decimal && value.toFixed(),
	decode: d
};

/**
 * Parse a decimal value safely from string, number, or Decimal.
 * Rejects empty/invalid values with a clear error.
 */
export function d(value: Decimal.Value): Decimal {
	if (typeof value === 'string' && value.trim() === '') {
		throw new Error('Cannot parse empty string as Decimal');
	}
	return new Decimal(value);
}

/**
 * Sum an iterable of Decimal values.
 */
export function sum(values: Iterable<Decimal>): Decimal {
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
 * Allocate an array of `length` Decimal zeros.
 */
export function zeroArray(length: number): Decimal[] {
	return Array.from({ length }, () => ZERO);
}

/**
 * Round a Decimal to 2 decimal places (standard BRL cents) using half-up.
 */
export function roundMoney(value: Decimal): Decimal {
	return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Return -1, 0, or 1 representing the sign of a decimal value (0 for null/undefined).
 */
export function decimalSign(value: Decimal | null | undefined): -1 | 0 | 1 {
	if (value === null || value === undefined || value.isZero()) return 0;
	return value.isNegative() ? -1 : 1;
}

/**
 * Parse a user-entered pt-BR decimal string (trimming whitespace and normalizing `,` to `.`).
 */
export function parseDecimalInput(raw: string): Decimal {
	return d(raw.trim().replace(',', '.'));
}

/**
 * Format an optional `Decimal` for pt-BR text inputs (using `,` as decimal separator).
 * When `decimals` is provided, rounds half-up to fixed precision; otherwise preserves natural digits.
 */
export function formatDecimalInput(value: Decimal | null | undefined, decimals?: number): string {
	if (!value) {
		return '';
	}
	const formatted =
		decimals === undefined
			? value.toFixed()
			: value.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals);
	return formatted.replace('.', ',');
}

/**
 * Format an arbitrary-precision quantity without trailing zeros or scientific notation.
 */
export function formatQuantity(value: Decimal, maxDecimals = 6): string {
	return value.toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * Format a Decimal as BRL currency (e.g., "R$ 1.234,56").
 * Float conversion happens strictly at the display boundary after rounding.
 */
export function formatBRL(value: Decimal): string {
	const rounded = roundMoney(value);
	return brlFormatter.format(rounded.toNumber());
}

/**
 * Format a Decimal or number in pt-BR decimal notation without currency symbol
 * (e.g., 1234.567 -> "1.234,57").
 */
export function formatNumberBR(value: Decimal | number, decimals = 2): string {
	const dec = value instanceof Decimal ? value : d(value);
	const rounded = dec.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
	if (decimals === 2) {
		return brDecimal2Formatter.format(rounded);
	}
	return new Intl.NumberFormat('pt-BR', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	}).format(rounded);
}

/**
 * Format a decimal fraction rate as percentage (e.g., 0.075 -> "7,50%").
 */
export function formatPercent(rateFraction: Decimal, decimals = 2): string {
	const pct = rateFraction.times(HUNDRED).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
	const formatted = new Intl.NumberFormat('pt-BR', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	}).format(pct.toNumber());
	return `${formatted}%`;
}

/**
 * Format a Renda Fixa PU or quota price (defaults to 6 decimal places).
 */
export function formatPU(value: Decimal, decimals = 6): string {
	const rounded = value.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
	return new Intl.NumberFormat('pt-BR', {
		minimumFractionDigits: 2,
		maximumFractionDigits: decimals
	}).format(rounded.toNumber());
}
