import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import { transport } from './hooks';

describe('SvelteKit Decimal transport hook', () => {
	it('encodes Decimal instances to exact strings and rejects non-Decimal values', () => {
		expect(transport.Decimal.encode(d('1234.567890'))).toBe('1234.56789');
		expect(transport.Decimal.encode(d('0'))).toBe('0');
		expect(transport.Decimal.encode('1234.56')).toBe(false);
		expect(transport.Decimal.encode(1234.56)).toBe(false);
		expect(transport.Decimal.encode(null)).toBe(false);
		expect(transport.Decimal.encode({ value: '123' })).toBe(false);
	});

	it('decodes encoded strings back into Decimal instances with project precision', () => {
		const decoded = transport.Decimal.decode('1042.183942');
		expect(decoded).toBeInstanceOf(Decimal);
		expect(decoded.eq(d('1042.183942'))).toBe(true);
	});
});
