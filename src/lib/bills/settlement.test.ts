import { describe, expect, it } from 'vitest';
import { d, ZERO } from '#lib/finance/decimal';
import { computeSettlementPayments } from './settlement';

describe('computeSettlementPayments', () => {
	it('matches all three members to the shared card prioritizing the card owner', () => {
		const payments = computeSettlementPayments(
			[
				{ memberId: 1, netBalance: d('66.67') },
				{ memberId: 2, netBalance: d('66.67') },
				{ memberId: 3, netBalance: d('66.66') }
			],
			[
				{
					kind: 'PAYMENT_METHOD',
					label: 'Cartão XP',
					paymentMethodId: 10,
					targetMemberId: null,
					ownerMemberId: 2,
					amount: d('200.00')
				}
			]
		);

		expect(
			payments.map((p) => ({
				from: p.fromMemberId,
				kind: p.targetKind,
				label: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 1, kind: 'PAYMENT_METHOD', label: 'Cartão XP', amount: '66.67' },
			{ from: 2, kind: 'PAYMENT_METHOD', label: 'Cartão XP', amount: '66.67' },
			{ from: 3, kind: 'PAYMENT_METHOD', label: 'Cartão XP', amount: '66.66' }
		]);
	});

	it('funds external bills and reimburses members whose VR/VA abates exceed their bill', () => {
		const payments = computeSettlementPayments(
			[
				{ memberId: 1, netBalance: d('-33.33') },
				{ memberId: 2, netBalance: d('116.67') },
				{ memberId: 3, netBalance: d('116.66') }
			],
			[
				{
					kind: 'PAYMENT_METHOD',
					label: 'Cartão XP',
					paymentMethodId: 10,
					targetMemberId: null,
					ownerMemberId: 2,
					amount: d('200.00')
				},
				{
					kind: 'MEMBER_REIMBURSEMENT',
					label: 'Eu',
					paymentMethodId: null,
					targetMemberId: 1,
					ownerMemberId: null,
					amount: d('33.33')
				}
			]
		);

		expect(
			payments.map((p) => ({
				from: p.fromMemberId,
				kind: p.targetKind,
				label: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 2, kind: 'PAYMENT_METHOD', label: 'Cartão XP', amount: '116.67' },
			{ from: 3, kind: 'PAYMENT_METHOD', label: 'Cartão XP', amount: '83.33' },
			{ from: 3, kind: 'MEMBER_REIMBURSEMENT', label: 'Eu', amount: '33.33' }
		]);
	});

	it('returns no payments when all balances and destinations are zero', () => {
		expect(
			computeSettlementPayments(
				[
					{ memberId: 1, netBalance: ZERO },
					{ memberId: 2, netBalance: ZERO }
				],
				[]
			)
		).toEqual([]);
	});
});
