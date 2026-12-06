import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE } from '#lib/finance/decimal';
import { getCycleWorkspace, openBillCycle } from '#lib/server/bills/cycles';
import { confirmPendingBillEntry } from '#lib/server/bills/entries';
import {
	createRecurringTemplate,
	deleteRecurringTemplate,
	instantiateRecurringBillsForCycle,
	listRecurringTemplates,
	toggleRecurringTemplateActive,
	updateRecurringTemplate
} from '#lib/server/bills/recurring';
import {
	createBillMember,
	createPaymentMethod,
	listBillMembers,
	listPaymentMethods
} from '#lib/server/bills/settings';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { users } from '#lib/server/db/schema';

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

describe('bills recurring templates & cycle instantiation', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('validates CRUD rules and auto-instantiates active fixed/variable templates on openBillCycle', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('4000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		createBillMember(ctx, {
			name: 'Bruno',
			defaultIncome: d('4000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		const [alice, bruno] = listBillMembers(ctx);

		createPaymentMethod(ctx, {
			name: 'Conta Casa',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: null,
			dueDay: null,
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
		const methods = listPaymentMethods(ctx);
		const conta = methods.find((m) => m.kind === 'CREDIT')!;
		const vr = methods.find((m) => m.kind === 'DEBIT')!;

		expect(
			createRecurringTemplate(ctx, {
				name: 'VR Mensal',
				dueDay: 10,
				amountMode: 'FIXED',
				defaultAmount: d('100.00'),
				paymentMethodId: vr.id,
				paidByMemberId: alice.id, // Locked to bucket owner (Bruno)
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createRecurringTemplate(ctx, {
				name: 'Faxina Pix',
				dueDay: 12,
				amountMode: 'FIXED',
				defaultAmount: d('200.00'),
				paymentMethodId: null,
				paidByMemberId: bruno.id,
				participants: [
					{ memberId: alice.id, weight: ONE },
					{ memberId: bruno.id, weight: ONE }
				],
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createRecurringTemplate(ctx, {
				name: 'Fixa sem valor',
				dueDay: 10,
				amountMode: 'FIXED',
				defaultAmount: null,
				paymentMethodId: conta.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			}).ok
		).toBe(false);

		expect(
			createRecurringTemplate(ctx, {
				name: 'Aluguel',
				dueDay: 5,
				amountMode: 'FIXED',
				defaultAmount: d('2000.00'),
				paymentMethodId: conta.id,
				paidByMemberId: alice.id,
				participants: [
					{ memberId: alice.id, weight: ONE },
					{ memberId: bruno.id, weight: ONE }
				],
				notes: 'Imobiliária'
			})
		).toEqual({ ok: true });

		expect(
			createRecurringTemplate(ctx, {
				name: 'Energia',
				dueDay: 31,
				amountMode: 'VARIABLE',
				defaultAmount: null,
				paymentMethodId: conta.id,
				paidByMemberId: alice.id,
				participants: [
					{ memberId: alice.id, weight: ONE },
					{ memberId: bruno.id, weight: ONE }
				],
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createRecurringTemplate(ctx, {
				name: 'Inativa',
				dueDay: 15,
				amountMode: 'FIXED',
				defaultAmount: d('50.00'),
				paymentMethodId: conta.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			})
		).toEqual({ ok: true });

		const templates = listRecurringTemplates(ctx);
		expect(templates.find((t) => t.name === 'VR Mensal')?.paidByMemberId).toBe(bruno.id);
		expect(templates.find((t) => t.name === 'Faxina Pix')?.paymentMethodId).toBeNull();
		const inativa = templates.find((t) => t.name === 'Inativa')!;
		toggleRecurringTemplateActive(ctx, inativa.id, false);

		openBillCycle(ctx, { referenceMonth: toYearMonth('2026-02'), notes: null });
		const feb = getCycleWorkspace(ctx, toYearMonth('2026-02'));
		expect(feb.entries).toHaveLength(4);

		const aluguel = feb.entries.find((e) => e.description === 'Aluguel')!;
		const energia = feb.entries.find((e) => e.description === 'Energia')!;
		expect(aluguel.kind).toBe('EXPENSE');
		expect(aluguel.status).toBe('CONFIRMED');
		expect(aluguel.amount.toFixed(2)).toBe('2000.00');
		expect(aluguel.date).toBe('2026-02-05');

		expect(energia.status).toBe('PENDING');
		expect(energia.amount.toFixed(2)).toBe('0.00');
		expect(energia.date).toBe('2026-02-28');
		expect(feb.evaluation?.pendingEntryCount).toBe(1);
		expect(feb.evaluation?.totalSharedGross.toFixed(2)).toBe('2300.00');

		expect(confirmPendingBillEntry(ctx, energia.id, d('300.00'))).toEqual({ ok: true });
		const febAfterConfirm = getCycleWorkspace(ctx, toYearMonth('2026-02'));
		expect(febAfterConfirm.evaluation?.pendingEntryCount).toBe(0);
		expect(febAfterConfirm.evaluation?.totalSharedGross.toFixed(2)).toBe('2600.00');

		expect(instantiateRecurringBillsForCycle(ctx, toYearMonth('2026-02'))).toEqual({
			ok: true,
			createdCount: 0
		});

		toggleRecurringTemplateActive(ctx, inativa.id, true);
		expect(instantiateRecurringBillsForCycle(ctx, toYearMonth('2026-02'))).toEqual({
			ok: true,
			createdCount: 1
		});
	});

	it('updates, deletes templates without removing existing cycle entries, and isolates tenants', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceCtx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');

		createBillMember(aliceCtx, {
			name: 'Alice',
			defaultIncome: d('4000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		const [alice] = listBillMembers(aliceCtx);
		createPaymentMethod(aliceCtx, {
			name: 'Conta Alice',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: null,
			dueDay: null,
			notes: null
		});
		const [conta] = listPaymentMethods(aliceCtx);

		createRecurringTemplate(aliceCtx, {
			name: 'Internet',
			dueDay: 10,
			amountMode: 'FIXED',
			defaultAmount: d('120.00'),
			paymentMethodId: conta.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});

		const [template] = listRecurringTemplates(aliceCtx);
		expect(listRecurringTemplates(bobCtx)).toHaveLength(0);
		expect(
			updateRecurringTemplate(bobCtx, template.id, {
				name: 'Hack',
				dueDay: 1,
				amountMode: 'FIXED',
				defaultAmount: d('1.00'),
				paymentMethodId: conta.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			}).ok
		).toBe(false);

		openBillCycle(aliceCtx, { referenceMonth: toYearMonth('2026-12'), notes: null });
		expect(deleteRecurringTemplate(aliceCtx, template.id)).toEqual({ ok: true });
		expect(listRecurringTemplates(aliceCtx)).toHaveLength(0);
		expect(getCycleWorkspace(aliceCtx, toYearMonth('2026-12')).entries).toHaveLength(1);
	});
});
