import { describe, expect, it } from 'vitest';
import { d, ONE, sum, ZERO } from '#lib/finance/decimal';
import { evaluateCycleRateio } from './rateio';
import type { RateioMemberInput, RateioPaymentMethodInput } from './types';

describe('evaluateCycleRateio', () => {
	const members: RateioMemberInput[] = [
		{
			id: 1,
			name: 'Alice',
			income: d('5000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			participates: true
		},
		{
			id: 2,
			name: 'Bruno',
			income: d('4000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			participates: true
		},
		{
			id: 3,
			name: 'Clara',
			income: d('4500.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			participates: true
		},
		{
			id: 4,
			name: 'Diego',
			income: d('1200.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			participates: true
		}
	];

	const paymentMethods: RateioPaymentMethodInput[] = [
		{ id: 10, name: 'Cartão XP', kind: 'CREDIT', ownerMemberId: 1 },
		{ id: 20, name: 'VR/VA Bruno', kind: 'DEBIT', ownerMemberId: 2 },
		{ id: 30, name: 'Conta Casa', kind: 'CREDIT', ownerMemberId: 1 }
	];

	it('splits a shared card purchase so every participant including the card owner owes their share', () => {
		const trio: RateioMemberInput[] = [
			{
				id: 1,
				name: 'Eu',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 2,
				name: 'Fernando',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 3,
				name: 'Pai',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			}
		];

		const result = evaluateCycleRateio({
			members: trio,
			paymentMethods: [{ id: 10, name: 'Cartão XP', kind: 'CREDIT', ownerMemberId: 2 }],
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('200.00'),
					paymentMethodId: 10,
					paidByMemberId: 2,
					participants: [
						{ memberId: 1, weight: ONE },
						{ memberId: 2, weight: ONE },
						{ memberId: 3, weight: ONE }
					]
				}
			]
		});

		expect(result.totalExternalBills.toFixed(2)).toBe('200.00');
		expect(result.totalAbates.eq(ZERO)).toBe(true);
		expect(result.members.map((m) => [m.memberName, m.netBalance.toFixed(2)])).toEqual([
			['Eu', '66.67'],
			['Fernando', '66.67'],
			['Pai', '66.66']
		]);
		expect(sum(result.members.map((m) => m.netBalance)).eq(d('200.00'))).toBe(true);
		expect(
			result.payments.map((p) => ({
				from: p.fromMemberId,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 1, target: 'Fernando', amount: '66.67' },
			{ from: 3, target: 'Fernando', amount: '66.66' }
		]);
		expect(
			result.detailedPayments.map((p) => ({
				from: p.fromMemberId,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 1, target: 'Cartão XP', amount: '66.67' },
			{ from: 2, target: 'Cartão XP', amount: '66.67' },
			{ from: 3, target: 'Cartão XP', amount: '66.66' }
		]);
	});

	it('turns excess VR/VA direct abates into a member reimbursement alongside card payments', () => {
		const trio: RateioMemberInput[] = [
			{
				id: 1,
				name: 'Eu',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 2,
				name: 'Fernando',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 3,
				name: 'Pai',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			}
		];
		const allThree = [1, 2, 3].map((memberId) => ({ memberId, weight: ONE }));

		const result = evaluateCycleRateio({
			members: trio,
			paymentMethods: [
				{ id: 10, name: 'Cartão XP', kind: 'CREDIT', ownerMemberId: 2 },
				{ id: 20, name: 'VR Eu', kind: 'DEBIT', ownerMemberId: 1 }
			],
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('200.00'),
					paymentMethodId: 10,
					paidByMemberId: 2,
					participants: allThree
				},
				{
					id: 2,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('150.00'),
					paymentMethodId: 20,
					paidByMemberId: 1,
					participants: allThree
				}
			]
		});

		expect(result.members.map((m) => [m.memberName, m.netBalance.toFixed(2)])).toEqual([
			['Eu', '-33.33'],
			['Fernando', '116.67'],
			['Pai', '116.66']
		]);
		expect(sum(result.members.map((m) => m.netBalance)).eq(d('200.00'))).toBe(true);
		expect(
			result.payments.map((p) => ({
				from: p.fromMemberId,
				kind: p.targetKind,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 3, kind: 'MEMBER_REIMBURSEMENT', target: 'Eu', amount: '33.33' },
			{ from: 3, kind: 'MEMBER_REIMBURSEMENT', target: 'Fernando', amount: '83.33' }
		]);
	});

	it('evaluates household bills, full/subset/personal card expenses, VR/VA abates, inflows, and income cap', () => {
		const allFour = [1, 2, 3, 4].map((memberId) => ({ memberId, weight: ONE }));
		const withoutDiego = [1, 2, 3].map((memberId) => ({ memberId, weight: ONE }));

		const result = evaluateCycleRateio({
			members,
			paymentMethods,
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('2000.00'),
					paymentMethodId: 30,
					paidByMemberId: 1,
					participants: allFour
				},
				{
					id: 2,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('200.00'),
					paymentMethodId: 10,
					paidByMemberId: 1,
					participants: allFour
				},
				{
					id: 3,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('150.00'),
					paymentMethodId: 10,
					paidByMemberId: 1,
					participants: withoutDiego
				},
				{
					id: 4,
					kind: 'EXPENSE',
					splitScope: 'PERSONAL',
					status: 'CONFIRMED',
					amount: d('100.00'),
					paymentMethodId: 10,
					paidByMemberId: 1,
					participants: [{ memberId: 4, weight: ONE }]
				},
				{
					id: 5,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('400.00'),
					paymentMethodId: 20,
					paidByMemberId: 2,
					participants: allFour
				},
				{
					id: 6,
					kind: 'CASH_INFLOW',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('200.00'),
					paymentMethodId: null,
					paidByMemberId: 1,
					participants: allFour
				}
			]
		});

		expect(result.totalSharedGross.toFixed(2)).toBe('2750.00');
		expect(result.totalInflows.toFixed(2)).toBe('200.00');
		expect(result.totalPersonal.toFixed(2)).toBe('100.00');
		expect(result.totalExternalBills.toFixed(2)).toBe('2450.00');
		expect(result.totalAbates.toFixed(2)).toBe('400.00');
		expect(result.pendingEntryCount).toBe(0);
		expect(result.allMembersCapped).toBe(false);
		expect(result.unabsorbedExcess.eq(ZERO)).toBe(true);

		const [alice, bruno, clara, diego] = result.members;

		expect(alice.sharedBeforeCap.toFixed(2)).toBe('650.00');
		expect(alice.sharedAfterCap.toFixed(2)).toBe('730.00');
		expect(alice.totalAbates.toFixed(2)).toBe('0.00');
		expect(alice.cashInflowsReceived.toFixed(2)).toBe('200.00');
		expect(alice.netBalance.toFixed(2)).toBe('930.00');

		expect(bruno.totalAbates.toFixed(2)).toBe('400.00');
		expect(bruno.netBalance.toFixed(2)).toBe('330.00');

		expect(clara.netBalance.toFixed(2)).toBe('730.00');

		expect(diego.wasCapped).toBe(true);
		expect(diego.capLimit?.toFixed(2)).toBe('360.00');
		expect(diego.capRelief.toFixed(2)).toBe('240.00');
		expect(diego.personalTotal.toFixed(2)).toBe('100.00');
		expect(diego.totalResponsibility.toFixed(2)).toBe('460.00');
		expect(diego.netBalance.toFixed(2)).toBe('460.00');

		// Conservation law: Σ netBalance === totalExternalBills
		expect(sum(result.members.map((m) => m.netBalance)).eq(result.totalExternalBills)).toBe(true);
		// Simplified Pix transfers net Alice's owned bills (2450 - 930 = 1520) with zero self-transfer
		expect(sum(result.payments.map((p) => p.amount)).eq(d('1520.00'))).toBe(true);
		expect(
			result.payments.map((p) => ({
				from: p.fromMemberId,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 2, target: 'Alice', amount: '330.00' },
			{ from: 3, target: 'Alice', amount: '730.00' },
			{ from: 4, target: 'Alice', amount: '460.00' }
		]);

		// Payment method breakdown sums match
		const xpCard = result.paymentMethods.find((m) => m.paymentMethodId === 10);
		expect(xpCard?.totalAmount.toFixed(2)).toBe('450.00');
		expect(sum(xpCard!.memberShares.map((s) => s.amount)).toFixed(2)).toBe('450.00');

		// sharedByMethod breaks down shared expenses per bucket dynamically
		expect(alice.sharedByMethod.map((s) => [s.paymentMethodName, s.amount.toFixed(2)])).toEqual([
			['Cartão XP', '100.00'],
			['Conta Casa', '500.00'],
			['VR/VA Bruno', '100.00']
		]);
	});

	it('excludes PENDING entries from calculations while counting them', () => {
		const result = evaluateCycleRateio({
			members: members.slice(0, 2),
			paymentMethods,
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('100.00'),
					paymentMethodId: 30,
					paidByMemberId: 1,
					participants: [
						{ memberId: 1, weight: ONE },
						{ memberId: 2, weight: ONE }
					]
				},
				{
					id: 2,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'PENDING',
					amount: d('500.00'),
					paymentMethodId: 30,
					paidByMemberId: 1,
					participants: [
						{ memberId: 1, weight: ONE },
						{ memberId: 2, weight: ONE }
					]
				}
			]
		});

		expect(result.pendingEntryCount).toBe(1);
		expect(result.totalSharedGross.toFixed(2)).toBe('100.00');
		expect(result.members[0].netBalance.toFixed(2)).toBe('50.00');
		expect(result.members[1].netBalance.toFixed(2)).toBe('50.00');
	});
});

describe('evaluateCycleRateio — detailed per-bucket settlement', () => {
	it('produces both collapsed and detailed per-bucket settlement views with cross-bucket adjustments', () => {
		const trio: RateioMemberInput[] = [
			{
				id: 1,
				name: 'Eu',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 2,
				name: 'Fernando',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 3,
				name: 'Pai',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			}
		];
		const allThree = [1, 2, 3].map((memberId) => ({ memberId, weight: ONE }));

		const result = evaluateCycleRateio({
			members: trio,
			paymentMethods: [
				{ id: 10, name: 'Cartao XP', kind: 'CREDIT', ownerMemberId: 2 },
				{ id: 20, name: 'Casa', kind: 'CREDIT', ownerMemberId: 3 },
				{ id: 30, name: 'Meu VR', kind: 'DEBIT', ownerMemberId: 1 }
			],
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('200.00'),
					paymentMethodId: 10,
					paidByMemberId: 2,
					participants: allThree
				},
				{
					id: 2,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('150.00'),
					paymentMethodId: 20,
					paidByMemberId: 3,
					participants: allThree
				},
				{
					id: 3,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('30.00'),
					paymentMethodId: 30,
					paidByMemberId: 1,
					participants: allThree
				},
				{
					id: 4,
					kind: 'CASH_INFLOW',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('50.00'),
					paymentMethodId: null,
					paidByMemberId: 1,
					participants: allThree
				}
			]
		});

		expect(
			result.payments.map((p) => ({
				from: p.fromMemberId,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 1, target: 'Fernando', amount: '90.00' },
			{ from: 1, target: 'Pai', amount: '40.00' }
		]);

		expect(
			result.detailedPayments.map((p) => ({
				from: p.fromMemberId,
				kind: p.targetKind,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([
			{ from: 1, kind: 'PAYMENT_METHOD', target: 'Cartao XP', amount: '66.67' },
			{ from: 1, kind: 'PAYMENT_METHOD', target: 'Casa', amount: '50.00' },
			{ from: 1, kind: 'MEMBER_REIMBURSEMENT', target: 'Fernando', amount: '6.67' },
			{ from: 1, kind: 'MEMBER_REIMBURSEMENT', target: 'Pai', amount: '6.66' },
			{ from: 2, kind: 'PAYMENT_METHOD', target: 'Cartao XP', amount: '66.67' },
			{ from: 2, kind: 'PAYMENT_METHOD', target: 'Casa', amount: '50.00' },
			{ from: 3, kind: 'PAYMENT_METHOD', target: 'Cartao XP', amount: '66.66' },
			{ from: 3, kind: 'PAYMENT_METHOD', target: 'Casa', amount: '50.00' }
		]);
	});

	it('treats raw member expenses (paymentMethodId = null) as direct abates with Pix reimbursement', () => {
		const duo: RateioMemberInput[] = [
			{
				id: 1,
				name: 'Alice',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			},
			{
				id: 2,
				name: 'Bruno',
				income: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				participates: true
			}
		];

		const result = evaluateCycleRateio({
			members: duo,
			paymentMethods: [],
			entries: [
				{
					id: 1,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('120.00'),
					paymentMethodId: null,
					paidByMemberId: 1,
					participants: [
						{ memberId: 1, weight: ONE },
						{ memberId: 2, weight: ONE }
					]
				}
			]
		});

		expect(result.totalExternalBills.eq(ZERO)).toBe(true);
		expect(result.totalAbates.toFixed(2)).toBe('120.00');
		expect(result.members[0].abatesByMethod[0].paymentMethodName).toBe('Direto (Pix / Dinheiro)');
		expect(result.members[0].sharedByMethod[0].paymentMethodName).toBe('Direto (Pix / Dinheiro)');
		expect(result.members.map((m) => m.netBalance.toFixed(2))).toEqual(['-60.00', '60.00']);
		expect(
			result.payments.map((p) => ({
				from: p.fromMemberId,
				kind: p.targetKind,
				target: p.targetLabel,
				amount: p.amount.toFixed(2)
			}))
		).toEqual([{ from: 2, kind: 'MEMBER_REIMBURSEMENT', target: 'Alice', amount: '60.00' }]);
		expect(result.detailedPayments).toEqual(result.payments);
	});
});
