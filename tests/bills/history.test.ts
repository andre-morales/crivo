import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE } from '#lib/utils/decimal';
import {
	deleteBillCycle,
	deleteBillCycleByMonth,
	getCycleWorkspace,
	openBillCycle
} from '#lib/server/bills/cycles';
import {
	confirmPendingBillEntry,
	createBillEntry,
	deleteBillEntry
} from '#lib/server/bills/entries';
import {
	closeBillCycle,
	CURRENT_REPORT_VERSION,
	getClosedCycleReportMeta,
	listBillCycleOverviews,
	loadCyclePrintableReport,
	regenerateClosedCycleReport
} from '#lib/server/bills/history';
import { createInstallmentPlan, listInstallmentPlans } from '#lib/server/bills/installments';
import { createRecurringTemplate } from '#lib/server/bills/recurring';
import {
	createBillMember,
	createPaymentMethod,
	listBillMembers,
	listPaymentMethods
} from '#lib/server/bills/settings';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import {
	billCycleReports,
	billEntries,
	billMembers,
	billPaymentMethods,
	users
} from '#lib/server/db/schema';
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

describe('bills manual cycle closing & immutable history', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('blocks closing when pending entries exist, then writes an immutable HTML report BLOB on close', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');
		const month = toYearMonth('2026-12');

		createBillMember(ctx, {
			name: 'Alice',
			defaultIncome: d('5000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			notes: null
		});
		createBillMember(ctx, {
			name: 'Diego',
			defaultIncome: d('1000.00'),
			incomeCapPercent: d('0.30'),
			defaultWeight: ONE,
			notes: null
		});
		const [alice, diego] = listBillMembers(ctx);

		createPaymentMethod(ctx, {
			name: 'Cartão XP',
			kind: 'CREDIT',
			ownerMemberId: alice.id,
			closingDay: 10,
			dueDay: 17,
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
		const card = methods.find((m) => m.name === 'Cartão XP')!;
		const conta = methods.find((m) => m.name === 'Conta Casa')!;

		createRecurringTemplate(ctx, {
			name: 'Energia',
			dueDay: 20,
			amountMode: 'VARIABLE',
			defaultAmount: null,
			paymentMethodId: conta.id,
			paidByMemberId: alice.id,
			participants: [
				{ memberId: alice.id, weight: ONE },
				{ memberId: diego.id, weight: ONE }
			],
			notes: null
		});

		openBillCycle(ctx, { referenceMonth: month, notes: null });
		createBillEntry(ctx, {
			referenceMonth: month,
			kind: 'EXPENSE',
			splitScope: 'SHARED',
			description: 'Mercado',
			date: toIsoDate('2026-12-10'),
			amount: d('1000.00'),
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [
				{ memberId: alice.id, weight: ONE },
				{ memberId: diego.id, weight: ONE }
			],
			notes: null
		});

		const workspace = getCycleWorkspace(ctx, month);
		const cycle = workspace.activeCycle!;
		const pendingEntry = workspace.entries.find((e) => e.status === 'PENDING')!;

		const openOverview = listBillCycleOverviews(ctx);
		expect(openOverview).toHaveLength(1);
		expect(openOverview[0].status).toBe('OPEN');
		expect(openOverview[0].pendingEntryCount).toBe(1);
		expect(openOverview[0].entryCount).toBe(2);
		expect(openOverview[0].totalSharedGross.toFixed(2)).toBe('1000.00');

		const openPreview = loadCyclePrintableReport(ctx, month);
		expect(openPreview).not.toBeNull();
		const openHtml = openPreview!.reportHtml.toString('utf8');
		expect(openHtml).toContain('<!doctype html>');
		expect(openHtml).toContain('Prévia em aberto');
		expect(openHtml).toContain('<style');

		const blocked = closeBillCycle(ctx, {
			cycleId: cycle.id,
			closedDate: toIsoDate('2027-01-03'),
			notes: 'Tentativa'
		});
		expect(blocked.ok).toBe(false);

		confirmPendingBillEntry(ctx, pendingEntry.id, d('200.00'));

		const closed = closeBillCycle(ctx, {
			cycleId: cycle.id,
			closedDate: toIsoDate('2027-01-03'),
			notes: 'Fechado no dia 3 <script>alert(1)</script>'
		});
		expect(closed).toEqual({ ok: true, referenceMonth: month });

		// Reject double-closing
		expect(
			closeBillCycle(ctx, {
				cycleId: cycle.id,
				closedDate: toIsoDate('2027-01-04'),
				notes: null
			}).ok
		).toBe(false);

		// Mutate live member and payment method names AFTER closing
		conn.db
			.update(billMembers)
			.set({ name: 'Alice Renomeada' })
			.where(eq(billMembers.id, alice.id))
			.run();
		conn.db
			.update(billPaymentMethods)
			.set({ name: 'Cartão Renomeado' })
			.where(eq(billPaymentMethods.id, card.id))
			.run();

		const history = listBillCycleOverviews(ctx);
		expect(history).toHaveLength(1);
		expect(history[0].status).toBe('CLOSED');
		expect(history[0].referenceMonth).toBe('2026-12');
		expect(history[0].closedDate).toBe('2027-01-03');
		expect(history[0].pendingEntryCount).toBe(0);
		expect(history[0].entryCount).toBe(2);
		expect(history[0].cappedMemberNames).toEqual(['Diego']);
		expect(history[0].totalSharedGross.toFixed(2)).toBe('1200.00');

		// Archived HTML report remains completely immutable despite subsequent live renames
		const meta = getClosedCycleReportMeta(ctx, month);
		expect(meta).not.toBeNull();
		expect(meta!.reportVersion).toBe(CURRENT_REPORT_VERSION);
		expect(meta!.isOutdated).toBe(false);

		const report = loadCyclePrintableReport(ctx, month);
		expect(report).not.toBeNull();
		const html = report!.reportHtml.toString('utf8');
		expect(html).toContain('Rateio — 12/2026');
		expect(html).toContain('Fechado em 03/01/2027');
		expect(html).toContain(`Relatório v${CURRENT_REPORT_VERSION}`);
		expect(html).toContain('Simplificado');
		expect(html).toContain('Por Destino');
		expect(html).toContain('Cartão XP');
		expect(html).toContain('Conta Casa');
		expect(html).toContain('Teto aplicado');
		expect(html).not.toContain('Alice Renomeada');
		expect(html).not.toContain('Cartão Renomeado');
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).toContain('&lt;script>alert(1)&lt;/script>');
		expect(html).not.toContain('<!--[');

		// Simulate an older archived report version and verify opt-in regeneration
		conn.db
			.update(billCycleReports)
			.set({
				reportVersion: 0,
				reportHtml: Buffer.from('<html>old v0</html>', 'utf8')
			})
			.where(eq(billCycleReports.cycleId, cycle.id))
			.run();

		const outdatedMeta = getClosedCycleReportMeta(ctx, month);
		expect(outdatedMeta?.reportVersion).toBe(0);
		expect(outdatedMeta?.isOutdated).toBe(true);
		expect(loadCyclePrintableReport(ctx, month)?.reportHtml.toString('utf8')).toBe(
			'<html>old v0</html>'
		);

		expect(regenerateClosedCycleReport(ctx, month)).toEqual({
			ok: true,
			reportVersion: CURRENT_REPORT_VERSION
		});
		const refreshedMeta = getClosedCycleReportMeta(ctx, month);
		expect(refreshedMeta?.reportVersion).toBe(CURRENT_REPORT_VERSION);
		expect(refreshedMeta?.isOutdated).toBe(false);
		expect(loadCyclePrintableReport(ctx, month)?.reportHtml.toString('utf8')).toContain(
			'Alice Renomeada'
		);
	});

	it('enforces tenant isolation for closing, listing, and reading closed cycle audits', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceCtx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');
		const month = toYearMonth('2026-12');

		createBillMember(aliceCtx, {
			name: 'Alice',
			defaultIncome: d('4000.00'),
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		openBillCycle(aliceCtx, { referenceMonth: month, notes: null });
		const aliceCycle = getCycleWorkspace(aliceCtx, month).activeCycle!;

		expect(
			closeBillCycle(bobCtx, {
				cycleId: aliceCycle.id,
				closedDate: toIsoDate('2027-01-02'),
				notes: null
			}).ok
		).toBe(false);

		expect(
			closeBillCycle(aliceCtx, {
				cycleId: aliceCycle.id,
				closedDate: toIsoDate('2027-01-02'),
				notes: null
			})
		).toEqual({ ok: true, referenceMonth: month });

		expect(listBillCycleOverviews(bobCtx)).toHaveLength(0);
		expect(getClosedCycleReportMeta(bobCtx, month)).toBeNull();
		expect(loadCyclePrintableReport(bobCtx, month)).toBeNull();
		expect(regenerateClosedCycleReport(bobCtx, month).ok).toBe(false);
	});

	it('deletes cycles along with all month entries while re-instantiating active installments on reopen and keeping tenant isolation', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceCtx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');
		const nov = toYearMonth('2026-11');
		const dec = toYearMonth('2026-12');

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

		openBillCycle(aliceCtx, { referenceMonth: nov, notes: null });
		openBillCycle(aliceCtx, { referenceMonth: dec, notes: null });

		for (const month of [nov, dec]) {
			createBillEntry(aliceCtx, {
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				description: `Avulso ${month}`,
				date: toIsoDate(`${month}-15`),
				amount: d('50.00'),
				paymentMethodId: card.id,
				paidByMemberId: alice.id,
				participants: [{ memberId: alice.id, weight: ONE }],
				notes: null
			});
		}

		createInstallmentPlan(aliceCtx, {
			description: 'Fone',
			totalAmount: d('200.00'),
			installmentCount: 2,
			purchaseDate: toIsoDate('2026-11-05'),
			firstReferenceMonth: nov,
			splitScope: 'SHARED',
			paymentMethodId: card.id,
			paidByMemberId: alice.id,
			participants: [{ memberId: alice.id, weight: ONE }],
			notes: null
		});

		const novCycle = getCycleWorkspace(aliceCtx, nov).activeCycle!;
		const decCycle = getCycleWorkspace(aliceCtx, dec).activeCycle!;

		expect(deleteBillCycle(bobCtx, novCycle.id).ok).toBe(false);
		expect(deleteBillCycleByMonth(bobCtx, dec).ok).toBe(false);

		// Deleting open November removes all November entries while active plan projects November
		expect(deleteBillCycle(aliceCtx, novCycle.id)).toEqual({ ok: true });
		expect(
			conn.db.select().from(billEntries).where(eq(billEntries.referenceMonth, nov)).all()
		).toHaveLength(0);
		const afterNovDelete = listInstallmentPlans(aliceCtx).plans;
		expect(afterNovDelete).toHaveLength(1);
		expect(afterNovDelete[0].slices.map((s) => [s.referenceMonth, s.hasCycle])).toEqual([
			[nov, false],
			[dec, true]
		]);

		// Reopening November re-instantiates Fone 1/2 (without the deleted one-off entry)
		openBillCycle(aliceCtx, { referenceMonth: nov, notes: null });
		const novEntries = getCycleWorkspace(aliceCtx, nov).entries;
		expect(novEntries.map((e) => [e.description, e.installmentNumber])).toEqual([['Fone', 1]]);

		// Removing Fone 2/2 from December, then deleting & reopening December brings it back
		const decSlice = getCycleWorkspace(aliceCtx, dec).entries.find(
			(e) => e.description === 'Fone'
		)!;
		expect(deleteBillEntry(aliceCtx, decSlice.id)).toEqual({ ok: true });
		expect(deleteBillCycle(aliceCtx, decCycle.id)).toEqual({ ok: true });
		openBillCycle(aliceCtx, { referenceMonth: dec, notes: null });
		const decEntries = getCycleWorkspace(aliceCtx, dec).entries;
		expect(decEntries.map((e) => [e.description, e.installmentNumber])).toEqual([['Fone', 2]]);

		// Close December, then delete the closed cycle
		const reopenedDec = getCycleWorkspace(aliceCtx, dec).activeCycle!;
		closeBillCycle(aliceCtx, {
			cycleId: reopenedDec.id,
			closedDate: toIsoDate('2027-01-03'),
			notes: null
		});
		expect(deleteBillCycleByMonth(aliceCtx, dec)).toEqual({ ok: true });
		expect(listBillCycleOverviews(aliceCtx).map((c) => [c.referenceMonth, c.status])).toEqual([
			[nov, 'OPEN']
		]);
		expect(getClosedCycleReportMeta(aliceCtx, dec)).toBeNull();
		expect(loadCyclePrintableReport(aliceCtx, dec)).toBeNull();
		expect(conn.db.select().from(billCycleReports).all()).toHaveLength(0);

		const finalPlans = listInstallmentPlans(aliceCtx).plans;
		expect(finalPlans).toHaveLength(1);
		expect(
			finalPlans[0].slices.map((s) => [s.referenceMonth, s.hasCycle, s.isClosedCycle])
		).toEqual([
			[nov, true, false],
			[dec, false, false]
		]);
	});
});
