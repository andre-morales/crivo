import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE, ZERO } from '#lib/finance/decimal';
import { getCycleWorkspace, openBillCycle, saveCycleMembers } from '#lib/server/bills/cycles';
import { createBillEntry, deleteBillEntry, updateBillEntry } from '#lib/server/bills/entries';
import {
	createBillMember,
	createPaymentMethod,
	listBillMembers,
	listPaymentMethods
} from '#lib/server/bills/settings';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { billCycles, users } from '#lib/server/db/schema';
import { toIsoDate } from '#lib/utils/date';

/**
 * Create a test user and return its tenant-scoped `UserDb` context.
 */
function createTestUserDb(conn: DbConnection, username: string): UserDb {
	const [user] = conn.db
		.insert(users)
		.values({ username, passwordHash: 'scrypt:00:00' })
		.returning({ id: users.id })
		.all();
	return { db: conn.db, userId: user.id };
}

describe('bills cycle workspace & entry lifecycle', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('requires active members before opening a cycle and copies member defaults on open', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');
		const month = toYearMonth('2026-12');

		expect(openBillCycle(ctx, { referenceMonth: month, notes: null }).ok).toBe(false);

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			notes: null
		});
		createBillMember(ctx, {
			name: 'Diego',
			defaultIncome: d('2000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			notes: null
		});

		expect(openBillCycle(ctx, { referenceMonth: month, notes: 'Fechamento de dez' })).toEqual({
			ok: true,
			referenceMonth: month
		});
		expect(openBillCycle(ctx, { referenceMonth: month, notes: null }).ok).toBe(false);

		const workspace = getCycleWorkspace(ctx, null);
		expect(workspace.activeCycle?.referenceMonth).toBe(month);
		expect(workspace.cycleMembers).toHaveLength(2);
		expect(workspace.cycleMembers[0].income?.toFixed(2)).toBe('5000.00');
		expect(workspace.cycleMembers[1].incomeCapPercent?.toFixed(2)).toBe('0.30');
	});

	it('evaluates cycle entries, updates per-cycle income caps, edits entries, and blocks closed cycles', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');
		const month = toYearMonth('2026-12');

		for (const [name, defaultIncome] of [
			['Alice', d('5000')],
			['Bruno', d('4000')],
			['Clara', d('4500')],
			['Diego', d('1200')]
		] as const) {
			createBillMember(ctx, {
				name,
				defaultIncome,
				incomeCapPercent: d('0.30'),
				defaultWeight: ONE,
				notes: null
			});
		}

		const members = listBillMembers(ctx);
		const byName = new Map(members.map((m) => [m.name, m]));
		const alice = byName.get('Alice')!;
		const bruno = byName.get('Bruno')!;
		const clara = byName.get('Clara')!;
		const diego = byName.get('Diego')!;

		createPaymentMethod(ctx, {
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
			notes: null
		});
		createPaymentMethod(ctx, {
			name: 'VR Bruno',
			kind: 'DEBIT',
			ownerMemberId: bruno.id,
			closingDay: null,
			dueDay: null,
			notes: null
		});
		createPaymentMethod(ctx, {
			name: 'Conta Casa',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: null,
			dueDay: null,
			notes: null
		});

		const methods = listPaymentMethods(ctx);
		const cardXp = methods.find((m) => m.name === 'Cartão XP')!;
		const vrBruno = methods.find((m) => m.name === 'VR Bruno')!;
		const contaCasa = methods.find((m) => m.name === 'Conta Casa')!;

		openBillCycle(ctx, { referenceMonth: month, notes: null });
		const allFour = [alice, bruno, clara, diego].map((m) => ({ memberId: m.id, weight: ONE }));
		const withoutDiego = [alice, bruno, clara].map((m) => ({ memberId: m.id, weight: ONE }));

		// Tenant-invalid payment method is rejected
		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Meio inexistente',
				date: toIsoDate('2026-12-05'),
				amount: d('100.00'),
				paymentMethodId: 999999,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: null
			}).ok
		).toBe(false);

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Aluguel',
				date: toIsoDate('2026-12-05'),
				amount: d('2000.00'),
				paymentMethodId: contaCasa.id,
				paidByMemberId: bruno.id, // Locked to bucket owner (Alice)
				participants: allFour,
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Café da família',
				date: toIsoDate('2026-12-06'),
				amount: d('200.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Presente pro irmão',
				date: toIsoDate('2026-12-07'),
				amount: d('150.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: alice.id,
				participants: withoutDiego,
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'PERSONAL',
				description: 'Compra pessoal Diego',
				date: toIsoDate('2026-12-08'),
				amount: d('100.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: diego.id, weight: ONE }],
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Mercado VR',
				date: toIsoDate('2026-12-09'),
				amount: d('400.00'),
				paymentMethodId: vrBruno.id,
				paidByMemberId: alice.id, // Locked to bucket owner (Bruno)
				participants: allFour,
				notes: null
			})
		).toEqual({ ok: true });

		// Raw-person direct Pix expense (paymentMethodId = null) generates abate for paidByMemberId
		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Pix Padaria',
				date: toIsoDate('2026-12-09'),
				amount: d('80.00'),
				paymentMethodId: null,
				paidByMemberId: clara.id,
				participants: allFour,
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'CASH_INFLOW',
				splitScope: 'PERSONAL', // Forced to SHARED automatically for CASH_INFLOW
				description: 'Reembolso convênio',
				date: toIsoDate('2026-12-10'),
				amount: d('200.00'),
				paymentMethodId: null,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: null
			})
		).toEqual({ ok: true });

		const ws = getCycleWorkspace(ctx, month);
		expect(ws.entries).toHaveLength(7);
		expect(ws.entries[0].splitScope).toBe('SHARED');
		expect(ws.entries.find((e) => e.description === 'Aluguel')?.paidByMemberId).toBe(alice.id);
		expect(ws.entries.find((e) => e.description === 'Mercado VR')?.paidByMemberId).toBe(bruno.id);

		const diegoRes = ws.evaluation!.members.find((m) => m.memberId === diego.id)!;
		const aliceRes = ws.evaluation!.members.find((m) => m.memberId === alice.id)!;
		const brunoRes = ws.evaluation!.members.find((m) => m.memberId === bruno.id)!;
		const claraRes = ws.evaluation!.members.find((m) => m.memberId === clara.id)!;
		expect(ws.evaluation!.totalExternalBills.toFixed(2)).toBe('2450.00');
		expect(ws.evaluation!.totalAbates.toFixed(2)).toBe('480.00');
		expect(diegoRes.wasCapped).toBe(true);
		expect(diegoRes.netBalance.toFixed(2)).toBe('460.00');
		expect(aliceRes.netBalance.toFixed(2)).toBe('956.67');
		expect(brunoRes.netBalance.toFixed(2)).toBe('356.67');
		expect(claraRes.totalAbates.toFixed(2)).toBe('80.00');
		expect(claraRes.netBalance.toFixed(2)).toBe('676.66');

		// Update Diego's cycle income upward -> cap no longer fires
		expect(
			saveCycleMembers(ctx, ws.activeCycle!.id, [
				{
					memberId: diego.id,
					income: d('4000.00'),
					incomeCapPercent: d('0.30'),
					participates: true
				}
			])
		).toEqual({ ok: true });

		const afterRaise = getCycleWorkspace(ctx, month);
		expect(afterRaise.evaluation!.members.find((m) => m.memberId === diego.id)!.wasCapped).toBe(
			false
		);

		// Edit and delete an entry
		const coffee = ws.entries.find((e) => e.description === 'Café da família')!;
		expect(
			updateBillEntry(ctx, coffee.id, {
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Café atualizado',
				date: toIsoDate('2026-12-06'),
				amount: d('160.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: 'Editado'
			})
		).toEqual({ ok: true });
		expect(
			getCycleWorkspace(ctx, month)
				.entries.find((e) => e.id === coffee.id)
				?.amount.toFixed(2)
		).toBe('160.00');

		// Bob cannot mutate Alice's cycle or entries
		expect(getCycleWorkspace(bobCtx, month).activeCycle).toBeNull();
		expect(
			saveCycleMembers(bobCtx, ws.activeCycle!.id, [
				{ memberId: diego.id, income: ZERO, incomeCapPercent: null, participates: true }
			]).ok
		).toBe(false);
		expect(deleteBillEntry(bobCtx, coffee.id).ok).toBe(false);

		// Close cycle -> all mutations blocked
		conn.db
			.update(billCycles)
			.set({ status: 'CLOSED', closedDate: toIsoDate('2026-12-31') })
			.where(and(eq(billCycles.id, ws.activeCycle!.id), eq(billCycles.userId, ctx.userId)))
			.run();

		expect(
			saveCycleMembers(ctx, ws.activeCycle!.id, [
				{ memberId: diego.id, income: d('1000'), incomeCapPercent: d('0.30'), participates: true }
			]).ok
		).toBe(false);
		expect(
			createBillEntry(ctx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Blocked',
				date: toIsoDate('2026-12-11'),
				amount: d('10.00'),
				paymentMethodId: null,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: null
			}).ok
		).toBe(false);
		expect(
			updateBillEntry(ctx, coffee.id, {
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: 'Blocked',
				date: toIsoDate('2026-12-06'),
				amount: d('160.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: alice.id,
				participants: allFour,
				notes: null
			}).ok
		).toBe(false);
		expect(deleteBillEntry(ctx, coffee.id).ok).toBe(false);
	});
});
