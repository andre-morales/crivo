import { describe, expect, it } from 'vitest';
import { safeParseFormSchema } from '#lib/server/forms';
import { createEntrySchema } from './schemas';

/**
 * Build a minimal `FormData` payload for `createEntrySchema` tests.
 */
function buildBaseEntryFormData(overrides: Record<string, string | null> = {}): FormData {
	const entries: Record<string, string> = {
		referenceMonth: '2026-12',
		kind: 'CARD_EXPENSE',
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

	it('defaults omitted installmentCount and firstReferenceMonth for non-card entries', () => {
		const fd = buildBaseEntryFormData({ kind: 'HOUSEHOLD_BILL' });
		const parsed = safeParseFormSchema(createEntrySchema, fd);

		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.data.installmentCount).toBe(1);
			expect(parsed.data.firstReferenceMonth).toBeNull();
		}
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
