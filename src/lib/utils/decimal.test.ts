import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
	d,
	decimalSign,
	decimalTransport,
	formatBRL,
	formatDecimalInput,
	formatNumberBR,
	formatPercent,
	formatPU,
	formatQuantity,
	maxZero,
	parseDecimalInput,
	roundMoney,
	sum,
	ZERO,
	zeroArray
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

	it('sums values accurately and clamps negative values with maxZero', () => {
		expect(sum([d('10.15'), d('20.25'), d('0.60')]).toFixed()).toBe('31');
		expect(maxZero(d('-5.25')).eq(ZERO)).toBe(true);
		expect(maxZero(d('5.25')).toFixed()).toBe('5.25');
	});

	it('rounds money half-up to 2 decimal places', () => {
		expect(roundMoney(d('10.005')).toFixed(2)).toBe('10.01');
		expect(roundMoney(d('10.004')).toFixed(2)).toBe('10.00');
	});

	it('formats BRL, percentages, and PUs in pt-BR locale', () => {
		// Intl pt-BR uses non-breaking space between R$ and digits
		expect(formatBRL(d('1234.567')).replace(/\u00a0/g, ' ')).toBe('R$ 1.234,57');
		expect(formatBRL(d('-50.1')).replace(/\u00a0/g, ' ')).toBe('-R$ 50,10');
		expect(formatNumberBR(d('1234.567'))).toBe('1.234,57');
		expect(formatNumberBR(1180.12)).toBe('1.180,12');
		expect(formatNumberBR(12.3456, 3)).toBe('12,346');
		expect(formatPercent(d('0.075'))).toBe('7,50%');
		expect(formatPercent(d('1.10'), 0)).toBe('110%');
		expect(formatPU(d('1042.183942'))).toBe('1.042,183942');
	});

	it('computes signs and formats quantities cleanly', () => {
		expect(decimalSign(null)).toBe(0);
		expect(decimalSign(undefined)).toBe(0);
		expect(decimalSign(ZERO)).toBe(0);
		expect(decimalSign(d('-0.01'))).toBe(-1);
		expect(decimalSign(d('12.34'))).toBe(1);

		expect(formatQuantity(d('10.000000'))).toBe('10');
		expect(formatQuantity(d('10.500000'))).toBe('10.5');
		expect(formatQuantity(d('0.1234567'))).toBe('0.123457');
	});

	it('allocates zero arrays of the requested length', () => {
		expect(zeroArray(0)).toEqual([]);
		const arr = zeroArray(3);
		expect(arr).toHaveLength(3);
		expect(arr.every((v) => v.eq(ZERO))).toBe(true);
	});

	it('formats and parses pt-BR decimal input strings', () => {
		expect(formatDecimalInput(null)).toBe('');
		expect(formatDecimalInput(undefined, 2)).toBe('');
		expect(formatDecimalInput(d('1234.5'), 2)).toBe('1234,50');
		expect(formatDecimalInput(d('1.5'))).toBe('1,5');
		expect(formatDecimalInput(d('30'))).toBe('30');

		expect(parseDecimalInput(' 1234,56 ').toFixed(2)).toBe('1234.56');
		expect(parseDecimalInput('42.5').toFixed()).toBe('42.5');
		expect(() => parseDecimalInput('   ')).toThrow();
	});

	it('encodes and decodes Decimal values via decimalTransport', () => {
		const encoded = decimalTransport.encode(d('99.95'));
		expect(encoded).toBe('99.95');
		expect(decimalTransport.encode(null)).toBe(false);
		expect(decimalTransport.encode('99.95')).toBe(false);

		const restored = decimalTransport.decode(encoded as string);
		expect(restored).toBeInstanceOf(Decimal);
		expect(restored.toFixed(2)).toBe('99.95');
	});
});
