/**
 * Helpers for encoding, parsing, and resolving unified payment-source selections
 * (either a user-defined payment bucket `method:<id>` or a raw member `member:<id>`).
 */

export interface PaymentSourceMethodLike {
	id: number;
	ownerMemberId: number;
}

export interface PaymentSourceMemberLike {
	id: number;
}

/**
 * Encode a payment method ID and payer member ID into a single select option value.
 */
export function encodePaymentSource(
	paymentMethodId: number | null,
	paidByMemberId: number
): string {
	return paymentMethodId !== null ? `method:${paymentMethodId}` : `member:${paidByMemberId}`;
}

/**
 * Pick the default select value when no initial entry/template is provided.
 */
export function defaultPaymentSource(
	paymentMethods: readonly PaymentSourceMethodLike[],
	members: readonly PaymentSourceMemberLike[]
): string {
	if (paymentMethods.length > 0) {
		return `method:${paymentMethods[0].id}`;
	}
	if (members.length > 0) {
		return `member:${members[0].id}`;
	}
	return '';
}

/**
 * Parse an encoded payment source string into a method ID or member ID.
 */
export function parsePaymentSource(value: string): {
	paymentMethodId: number | null;
	memberId: number | null;
} {
	if (value.startsWith('method:')) {
		const id = Number(value.slice('method:'.length));
		return Number.isInteger(id) && id > 0
			? { paymentMethodId: id, memberId: null }
			: { paymentMethodId: null, memberId: null };
	}
	if (value.startsWith('member:')) {
		const id = Number(value.slice('member:'.length));
		return Number.isInteger(id) && id > 0
			? { paymentMethodId: null, memberId: id }
			: { paymentMethodId: null, memberId: null };
	}
	return { paymentMethodId: null, memberId: null };
}

/**
 * Resolve an encoded payment source string into `{ paymentMethodId, paidByMemberId }`,
 * falling back safely when lists change.
 */
export function resolvePaymentSource(
	value: string,
	paymentMethods: readonly PaymentSourceMethodLike[],
	members: readonly PaymentSourceMemberLike[]
): { paymentMethodId: number | null; paidByMemberId: number } {
	const parsed = parsePaymentSource(value);
	if (parsed.paymentMethodId !== null) {
		const method = paymentMethods.find((m) => m.id === parsed.paymentMethodId);
		if (method) {
			return { paymentMethodId: method.id, paidByMemberId: method.ownerMemberId };
		}
	}
	if (parsed.memberId !== null) {
		const member = members.find((m) => m.id === parsed.memberId);
		if (member) {
			return { paymentMethodId: null, paidByMemberId: member.id };
		}
	}
	if (paymentMethods.length > 0) {
		return {
			paymentMethodId: paymentMethods[0].id,
			paidByMemberId: paymentMethods[0].ownerMemberId
		};
	}
	return {
		paymentMethodId: null,
		paidByMemberId: members.length > 0 ? members[0].id : 0
	};
}
