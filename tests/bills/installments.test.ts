import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE } from '#lib/finance/decimal';
import { getCycleWorkspace, openBillCycle } from '#lib/server/bills/cycles';
import { deleteBillEntry } from '#lib/server/bills/entries';
import {
	cancelFutureInstallments,
	createInstallmentPlan,
	instantiateInstallmentsForCycle,
	listInstallmentPlans
} from '#lib/server/bills/installments';
import {
	createBillMember,
	createPaymentMethod,
	listBillMembers,
	listPaymentMethods
} from '#lib/server/bills/settings';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { billCycles, billEntries, users } from '#lib/server/db/schema';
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

describe('bills installment plans', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('materializes cent-exact slices across year boundaries with copied weighted participants', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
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
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
			notes: null
		});
		const [card] = listPaymentMethods(ctx);

		const res = createInstallmentPlan(ctx, {
			description: 'Geladeira',
			totalAmount: d('100.00'),
			installmentCount: 3,
			purchaseDate: toIsoDate('2026-11-12'),
			firstReferenceMonth: toYearMonth('2026-11'),
			splitScope: 'SHARED',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [
				{ memberId: alice.id, weight: d('2') },
				{ memberId: bruno.id, weight: ONE }
			],
			notes: 'Compra em 3x'
		});
		expect(res).toEqual({ ok: true });

		// No ghost bill_entries rows should be created for unopened future months
		expect(conn.db.select().from(billEntries).all()).toHaveLength(0);

		const overview = listInstallmentPlans(ctx);
		expect(overview.activePlansCount).toBe(1);
		expect(overview.totalRemainingAmount.toFixed(2)).toBe('100.00');
		expect(overview.plans).toHaveLength(1);
		expect(overview.plans[0].slices.map((s) => s.referenceMonth)).toEqual([
			'2026-11',
			'2026-12',
			'2027-01'
		]);
		expect(overview.plans[0].slices.map((s) => s.amount.toFixed(2))).toEqual([
			'33.34',
			'33.33',
			'33.33'
		]);
		expect(overview.plans[0].slices.map((s) => s.entryId)).toEqual([null, null, null]);
		expect(overview.plans[0].slices.map((s) => s.hasCycle)).toEqual([false, false, false]);
		expect(overview.monthlyCommitments.every((m) => !m.hasCycle)).toBe(true);

		openBillCycle(ctx, { referenceMonth: toYearMonth('2027-01'), notes: null });
		const afterOpenOverview = listInstallmentPlans(ctx);
		expect(afterOpenOverview.plans[0].slices.map((s) => s.hasCycle)).toEqual([false, false, true]);
		expect(afterOpenOverview.plans[0].slices[2].entryId).toBeGreaterThan(0);
		expect(
			afterOpenOverview.monthlyCommitments.find((m) => m.referenceMonth === '2027-01')?.hasCycle
		).toBe(true);
		const janWorkspace = getCycleWorkspace(ctx, toYearMonth('2027-01'));
		expect(janWorkspace.entries).toHaveLength(1);
		expect(janWorkspace.entries[0].installmentNumber).toBe(3);
		expect(janWorkspace.entries[0].installmentTotal).toBe(3);
		expect(janWorkspace.entries[0].splitScope).toBe('SHARED');
		expect(janWorkspace.entries[0].amount.toFixed(2)).toBe('33.33');
		expect(janWorkspace.entries[0].participants).toHaveLength(2);
		expect(
			janWorkspace.entries[0].participants.find((p) => p.memberId === alice.id)?.weight.eq(d('2'))
		).toBe(true);
	});

	it('allows removing a single slice from an open cycle and restoring it idempotently via instantiateInstallmentsForCycle', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		const [alice] = listBillMembers(ctx);
		createPaymentMethod(ctx, {
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
			notes: null
		});
		const [card] = listPaymentMethods(ctx);

		const nov = toYearMonth('2026-11');
		const dec = toYearMonth('2026-12');
		openBillCycle(ctx, { referenceMonth: nov, notes: null });
		openBillCycle(ctx, { referenceMonth: dec, notes: null });

		createInstallmentPlan(ctx, {
			description: 'Monitor',
			totalAmount: d('600.00'),
			installmentCount: 2,
			purchaseDate: toIsoDate('2026-11-05'),
			firstReferenceMonth: nov,
			splitScope: 'PERSONAL',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});

		const decEntriesBefore = getCycleWorkspace(ctx, dec).entries;
		expect(decEntriesBefore).toHaveLength(1);
		expect(deleteBillEntry(ctx, decEntriesBefore[0].id)).toEqual({ ok: true });
		expect(getCycleWorkspace(ctx, dec).entries).toHaveLength(0);

		const overviewAfterDelete = listInstallmentPlans(ctx);
		expect(overviewAfterDelete.plans[0].slices.map((s) => s.referenceMonth)).toEqual([nov]);
		expect(overviewAfterDelete.totalRemainingAmount.toFixed(2)).toBe('300.00');

		expect(instantiateInstallmentsForCycle(ctx, dec)).toEqual({ ok: true, createdCount: 1 });
		expect(instantiateInstallmentsForCycle(ctx, dec)).toEqual({ ok: true, createdCount: 0 });

		const decEntriesAfter = getCycleWorkspace(ctx, dec).entries;
		expect(decEntriesAfter).toHaveLength(1);
		expect(decEntriesAfter[0].splitScope).toBe('PERSONAL');
		expect(decEntriesAfter[0].installmentNumber).toBe(2);
	});

	it('supports installments on DEBIT buckets and raw members, while rejecting closed cycles', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		const [alice] = listBillMembers(ctx);

		createPaymentMethod(ctx, {
			name: 'VR Alice',
			kind: 'DEBIT',
			ownerMemberId: alice.id,
			closingDay: null,
			dueDay: null,
			notes: null
		});
		createPaymentMethod(ctx, {
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
			notes: null
		});
		const methods = listPaymentMethods(ctx);
		const vr = methods.find((m) => m.kind === 'DEBIT')!;
		const card = methods.find((m) => m.kind === 'CREDIT')!;

		expect(
			createInstallmentPlan(ctx, {
				description: 'Parcelado VR',
				totalAmount: d('200.00'),
				installmentCount: 2,
				purchaseDate: toIsoDate('2026-10-05'),
				firstReferenceMonth: toYearMonth('2026-10'),
				splitScope: 'SHARED',
				paymentMethodId: vr.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			})
		).toEqual({ ok: true });

		expect(
			createInstallmentPlan(ctx, {
				description: 'Parcelado Pix',
				totalAmount: d('300.00'),
				installmentCount: 3,
				purchaseDate: toIsoDate('2026-10-05'),
				firstReferenceMonth: toYearMonth('2026-10'),
				splitScope: 'SHARED',
				paymentMethodId: null,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			})
		).toEqual({ ok: true });

		const overview = listInstallmentPlans(ctx);
		expect(overview.plans).toHaveLength(2);
		expect(
			overview.plans.find((p) => p.description === 'Parcelado Pix')?.paymentMethodId
		).toBeNull();
		expect(overview.plans.find((p) => p.description === 'Parcelado VR')?.paymentMethodKind).toBe(
			'DEBIT'
		);

		openBillCycle(ctx, { referenceMonth: toYearMonth('2026-12'), notes: null });
		conn.db
			.update(billCycles)
			.set({ status: 'CLOSED', closedDate: toIsoDate('2027-01-02') })
			.where(
				and(
					eq(billCycles.userId, ctx.userId),
					eq(billCycles.referenceMonth, toYearMonth('2026-12'))
				)
			)
			.run();

		const closedRes = createInstallmentPlan(ctx, {
			description: 'Teste fechado',
			totalAmount: d('300.00'),
			installmentCount: 3,
			purchaseDate: toIsoDate('2026-11-05'),
			firstReferenceMonth: toYearMonth('2026-11'),
			splitScope: 'SHARED',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});
		expect(closedRes.ok).toBe(false);
	});

	it('cancels only open slices while preserving closed-cycle slices and isolates tenants', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceCtx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');

		createBillMember(aliceCtx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		const [alice] = listBillMembers(aliceCtx);
		createPaymentMethod(aliceCtx, {
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
			notes: null
		});
		const [card] = listPaymentMethods(aliceCtx);

		createInstallmentPlan(aliceCtx, {
			description: 'Notebook',
			totalAmount: d('300.00'),
			installmentCount: 3,
			purchaseDate: toIsoDate('2026-11-02'),
			firstReferenceMonth: toYearMonth('2026-11'),
			splitScope: 'PERSONAL',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});

		const [plan] = listInstallmentPlans(aliceCtx).plans;
		expect(listInstallmentPlans(bobCtx).plans).toHaveLength(0);
		expect(cancelFutureInstallments(bobCtx, plan.id).ok).toBe(false);

		openBillCycle(aliceCtx, { referenceMonth: toYearMonth('2026-11'), notes: null });
		conn.db
			.update(billCycles)
			.set({ status: 'CLOSED', closedDate: toIsoDate('2026-12-01') })
			.where(
				and(
					eq(billCycles.userId, aliceCtx.userId),
					eq(billCycles.referenceMonth, toYearMonth('2026-11'))
				)
			)
			.run();

		expect(cancelFutureInstallments(aliceCtx, plan.id)).toEqual({ ok: true });
		const afterCancel = listInstallmentPlans(aliceCtx);
		expect(afterCancel.plans).toHaveLength(1);
		expect(afterCancel.plans[0].slices).toHaveLength(1);
		expect(afterCancel.plans[0].slices[0].referenceMonth).toBe('2026-11');
		expect(afterCancel.activePlansCount).toBe(0);
		expect(afterCancel.totalRemainingAmount.toFixed(2)).toBe('0.00');

		expect(cancelFutureInstallments(aliceCtx, plan.id).ok).toBe(false);

		// Opening December later does not resurrect cancelled future slices
		openBillCycle(aliceCtx, { referenceMonth: toYearMonth('2026-12'), notes: null });
		expect(getCycleWorkspace(aliceCtx, toYearMonth('2026-12')).entries).toHaveLength(0);

		// Cancelling a plan with no closed slices removes the plan completely
		createInstallmentPlan(aliceCtx, {
			description: 'Mouse',
			totalAmount: d('200.00'),
			installmentCount: 2,
			purchaseDate: toIsoDate('2026-12-02'),
			firstReferenceMonth: toYearMonth('2026-12'),
			splitScope: 'SHARED',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});
		const mousePlan = listInstallmentPlans(aliceCtx).plans.find((p) => p.description === 'Mouse')!;
		expect(cancelFutureInstallments(aliceCtx, mousePlan.id)).toEqual({ ok: true });
		expect(listInstallmentPlans(aliceCtx).plans.some((p) => p.id === mousePlan.id)).toBe(false);
	});
});
