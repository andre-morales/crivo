import { describe, expect, it } from 'vitest';
import {
	defaultPaymentSource,
	encodePaymentSource,
	parsePaymentSource,
	resolvePaymentSource
} from './payment-source';

describe('payment source helpers', () => {
	const methods = [
		{ id: 10, ownerMemberId: 1 },
		{ id: 20, ownerMemberId: 2 }
	];
	const members = [{ id: 1 }, { id: 2 }];

	it('encodes, defaults, parses, and resolves bucket and raw member sources', () => {
		expect(encodePaymentSource(10, 1)).toBe('method:10');
		expect(encodePaymentSource(null, 2)).toBe('member:2');
		expect(defaultPaymentSource(methods, members)).toBe('method:10');
		expect(defaultPaymentSource([], members)).toBe('member:1');

		expect(parsePaymentSource('method:20')).toEqual({ paymentMethodId: 20, memberId: null });
		expect(parsePaymentSource('member:2')).toEqual({ paymentMethodId: null, memberId: 2 });
		expect(parsePaymentSource('invalid')).toEqual({ paymentMethodId: null, memberId: null });

		expect(resolvePaymentSource('method:20', methods, members)).toEqual({
			paymentMethodId: 20,
			paidByMemberId: 2
		});
		expect(resolvePaymentSource('member:2', methods, members)).toEqual({
			paymentMethodId: null,
			paidByMemberId: 2
		});
		// Falls back cleanly if method is no longer in list
		expect(resolvePaymentSource('method:999', methods, members)).toEqual({
			paymentMethodId: 10,
			paidByMemberId: 1
		});
	});
});
