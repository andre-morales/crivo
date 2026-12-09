import { describe, expect, it } from 'vitest';
import { safeParseFormSchema } from '#lib/server/forms';
import { createEntrySchema } from './schemas';

/**
 * Build a minimal `FormData` payload for `createEntrySchema` tests.
 */
function buildBaseEntryFormData(overrides: Record<string, string | null> = {}): FormData {
	const entries: Record<string, string> = {
		referenceMonth: '2026-12',
		kind: 'EXPENSE',
		splitScope: 'SHARED',
		description: 'Café da família',
		date: '2026-12-05',
		amount: '200,00',
		paymentMethodId: '1',
		paidByMemberId: '1',
		participantsJson: JSON.stringify([{ memberId: 1, weight: '1' }])
	};

	const formData = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		if (overrides[key] === null) {
			continue;
		}
		formData.set(key, overrides[key] ?? value);
	}
	for (const [key, value] of Object.entries(overrides)) {
		if (value !== null && !(key in entries)) {
			formData.set(key, value);
		}
	}
	return formData;
}

describe('bills route form schemas', () => {
	it('parses a regular 1x credit purchase when firstReferenceMonth is omitted', () => {
		const fd = buildBaseEntryFormData({ installmentCount: '1' });
		const parsed = safeParseFormSchema(createEntrySchema, fd);

		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.data.installmentCount).toBe(1);
			expect(parsed.data.firstReferenceMonth).toBeNull();
		}
	});

	it('allows raw-person expenses (paymentMethodId omitted) for 1x and multi-installment plans', () => {
		const single = safeParseFormSchema(
			createEntrySchema,
			buildBaseEntryFormData({ paymentMethodId: '' })
		);
		expect(single.ok).toBe(true);
		if (single.ok) {
			expect(single.data.paymentMethodId).toBeNull();
			expect(single.data.installmentCount).toBe(1);
		}

		const multi = safeParseFormSchema(
			createEntrySchema,
			buildBaseEntryFormData({ paymentMethodId: '', installmentCount: '3' })
		);
		expect(multi.ok).toBe(true);
		if (multi.ok) {
			expect(multi.data.paymentMethodId).toBeNull();
			expect(multi.data.installmentCount).toBe(3);
		}
	});

	it('rejects installments on CASH_INFLOW entries', () => {
		const fd = buildBaseEntryFormData({
			kind: 'CASH_INFLOW',
			paymentMethodId: '',
			installmentCount: '3'
		});
		const parsed = safeParseFormSchema(createEntrySchema, fd);
		expect(parsed.ok).toBe(false);
	});

	it('parses multi-installment credit purchases with explicit firstReferenceMonth', () => {
		const fd = buildBaseEntryFormData({
			installmentCount: '3',
			firstReferenceMonth: '2027-01'
		});
		const parsed = safeParseFormSchema(createEntrySchema, fd);

		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.data.installmentCount).toBe(3);
			expect(parsed.data.firstReferenceMonth).toBe('2027-01');
		}
	});

	it('rejects invalid firstReferenceMonth and out-of-range installmentCount', () => {
		const badMonth = safeParseFormSchema(
			createEntrySchema,
			buildBaseEntryFormData({ installmentCount: '3', firstReferenceMonth: 'invalid' })
		);
		expect(badMonth.ok).toBe(false);

		const zeroCount = safeParseFormSchema(
			createEntrySchema,
			buildBaseEntryFormData({ installmentCount: '0' })
		);
		expect(zeroCount.ok).toBe(false);

		const overCount = safeParseFormSchema(
			createEntrySchema,
			buildBaseEntryFormData({ installmentCount: '61' })
		);
		expect(overCount.ok).toBe(false);
	});
});
