import { describe, expect, it } from 'vitest';
import { d, ONE } from '#lib/finance/decimal';
import { toIsoDate } from '#lib/utils/date';
import { evaluateCycleRateio } from './rateio';
import {
	type ClosedCycleSnapshot,
	deserializeCycleSnapshot,
	formatCycleSummaryText,
	serializeCycleSnapshot
} from './snapshot';
import { toYearMonth } from './year-month';

describe('closed cycle snapshot serialization & summary', () => {
	it('round-trips Decimal fields and generates a readable pt-BR summary', () => {
		const evaluation = evaluateCycleRateio({
			members: [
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
					name: 'Diego',
					income: d('1000.00'),
					incomeCapPercent: d('0.30'),
					defaultWeight: ONE,
					participates: true
				}
			],
			paymentMethods: [
				{
					id: 10,
					name: 'Cartão XP',
					kind: 'CREDIT',
					ownerMemberId: 1
				}
			],
			entries: [
				{
					id: 100,
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					amount: d('1000.00'),
					paymentMethodId: 10,
					paidByMemberId: 1,
					participants: [
						{ memberId: 1, weight: ONE },
						{ memberId: 2, weight: ONE }
					]
				}
			]
		});

		const snapshot: ClosedCycleSnapshot = {
			version: 1,
			referenceMonth: toYearMonth('2026-12'),
			closedDate: toIsoDate('2027-01-03'),
			closedAt: '2027-01-03T12:00:00.000Z',
			notes: 'Fechamento de dezembro',
			cycleMembers: [
				{
					memberId: 1,
					memberName: 'Alice',
					defaultWeight: ONE,
					income: d('5000.00'),
					incomeCapPercent: d('0.30'),
					participates: true
				},
				{
					memberId: 2,
					memberName: 'Diego',
					defaultWeight: ONE,
					income: d('1000.00'),
					incomeCapPercent: null,
					participates: true
				}
			],
			entries: [
				{
					id: 100,
					referenceMonth: toYearMonth('2026-12'),
					kind: 'EXPENSE',
					splitScope: 'SHARED',
					status: 'CONFIRMED',
					description: 'Mercado',
					date: toIsoDate('2026-12-10'),
					amount: d('1000.00'),
					paymentMethodId: 10,
					paymentMethodName: 'Cartão XP',
					paymentMethodKind: 'CREDIT',
					paidByMemberId: 1,
					paidByMemberName: 'Alice',
					installmentNumber: null,
					installmentTotal: null,
					notes: null,
					participants: [
						{ memberId: 1, memberName: 'Alice', weight: ONE },
						{ memberId: 2, memberName: 'Diego', weight: ONE }
					]
				}
			],
			evaluation
		};

		const raw = serializeCycleSnapshot(snapshot);
		const restored = deserializeCycleSnapshot(raw);

		expect(restored.version).toBe(1);
		expect(restored.referenceMonth).toBe('2026-12');
		expect(restored.closedDate).toBe('2027-01-03');
		expect(restored.cycleMembers[0].income?.toFixed(2)).toBe('5000.00');
		expect(restored.cycleMembers[1].incomeCapPercent).toBeNull();
		expect(restored.entries[0].amount.toFixed(2)).toBe('1000.00');
		expect(restored.entries[0].paymentMethodKind).toBe('CREDIT');
		expect(restored.evaluation.members[0].sharedByMethod[0].paymentMethodName).toBe('Cartão XP');
		expect(restored.evaluation.totalSharedGross.toFixed(2)).toBe('1000.00');
		expect(restored.evaluation.members[1].wasCapped).toBe(true);
		expect(restored.evaluation.members[1].capLimit?.toFixed(2)).toBe('300.00');
		expect(restored.evaluation.payments[0].amount.toFixed(2)).toBe('300.00');
		expect(restored.evaluation.detailedPayments[0].amount.toFixed(2)).toBe('500.00');

		const summary = formatCycleSummaryText(restored);
		expect(summary).toContain('Rateio — 12/2026 (fechado em 03/01/2027)');
		expect(summary).toContain('Observações: Fechamento de dezembro');
		expect(summary).toContain('Diego [Teto aplicado]');
		expect(summary).toContain('Diego → Alice: R$ 300,00');
		expect(summary).toContain('Cartão XP: R$ 1.000,00');
	});
});
