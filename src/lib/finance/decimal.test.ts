import { describe, expect, it } from 'vitest';
import {
	d,
	decimalSign,
	dOrZero,
	formatBRL,
	formatPercent,
	formatPU,
	formatQuantity,
	maxZero,
	roundMoney,
	serializeDecimals,
	sum,
	toStorageString,
	ZERO
} from './decimal';

describe('decimal helpers', () => {
	it('avoids IEEE-754 floating-point drift', () => {
		expect(d('0.1').plus(d('0.2')).eq(d('0.3'))).toBe(true);
		expect(d('1042.183942').times('15').toFixed()).toBe('15632.75913');
	});

	it('throws on empty strings', () => {
		expect(() => d('')).toThrow();
		expect(() => d('   ')).toThrow();
	});

	it('handles dOrZero for null, undefined, and empty string', () => {
		expect(dOrZero(null).eq(ZERO)).toBe(true);
		expect(dOrZero(undefined).eq(ZERO)).toBe(true);
		expect(dOrZero('').eq(ZERO)).toBe(true);
		expect(dOrZero('42.5').toFixed()).toBe('42.5');
	});

	it('sums values accurately and clamps negative values with maxZero', () => {
		expect(sum(['10.15', '20.25', '0.60']).toFixed()).toBe('31');
		expect(maxZero(d('-5.25')).eq(ZERO)).toBe(true);
		expect(maxZero(d('5.25')).toFixed()).toBe('5.25');
	});

	it('rounds money half-up to 2 decimal places', () => {
		expect(roundMoney('10.005').toFixed(2)).toBe('10.01');
		expect(roundMoney('10.004').toFixed(2)).toBe('10.00');
		expect(toStorageString('1042.18394200')).toBe('1042.183942');
	});

	it('formats BRL, percentages, and PUs in pt-BR locale', () => {
		// Intl pt-BR uses non-breaking space between R$ and digits
		expect(formatBRL('1234.567').replace(/\u00a0/g, ' ')).toBe('R$ 1.234,57');
		expect(formatBRL('-50.1').replace(/\u00a0/g, ' ')).toBe('-R$ 50,10');
		expect(formatPercent('0.075')).toBe('7,50%');
		expect(formatPercent('1.10', 0)).toBe('110%');
		expect(formatPU('1042.183942')).toBe('1.042,183942');
	});

	it('serializes nested Decimals, computes signs, and formats quantities cleanly', () => {
		const serialized = serializeDecimals({
			total: d('123.4500'),
			empty: null,
			items: [{ value: d('-0.5'), label: 'x' }]
		});
		expect(serialized).toEqual({
			total: '123.45',
			empty: null,
			items: [{ value: '-0.5', label: 'x' }]
		});

		expect(decimalSign(null)).toBe(0);
		expect(decimalSign(undefined)).toBe(0);
		expect(decimalSign('  ')).toBe(0);
		expect(decimalSign('0')).toBe(0);
		expect(decimalSign('-0.01')).toBe(-1);
		expect(decimalSign(d('12.34'))).toBe(1);

		expect(formatQuantity('10.000000')).toBe('10');
		expect(formatQuantity('10.500000')).toBe('10.5');
		expect(formatQuantity('0.1234567')).toBe('0.123457');
	});
});
