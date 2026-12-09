import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE } from '#lib/utils/decimal';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import {
	billCycleMembers,
	billCycleReports,
	billCycles,
	billEntries,
	billEntryParticipants,
	billInstallmentPlanParticipants,
	billInstallmentPlans,
	billMembers,
	billPaymentMethods,
	billRecurringTemplateParticipants,
	billRecurringTemplates,
	users
} from '#lib/server/db/schema';
import { toIsoDate } from '#lib/utils/date';

describe('bills SQLite schema & migration', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('creates all bill_* tables, preserves Decimal precision, enforces uniques, and cascades on user delete', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const [alice] = conn.db
			.insert(users)
			.values({ username: 'alice', passwordHash: 'hash-a' })
			.returning()
			.all();
		const [bob] = conn.db
			.insert(users)
			.values({ username: 'bob', passwordHash: 'hash-b' })
			.returning()
			.all();

		const [memberA] = conn.db
			.insert(billMembers)
			.values({
				userId: alice.id,
				name: 'Alice',
				defaultIncome: d('5000.00'),
				incomeCapPercent: d('0.30'),
				defaultWeight: ONE
			})
			.returning()
			.all();

		expect(memberA.defaultIncome?.eq(d('5000'))).toBe(true);
		expect(memberA.incomeCapPercent?.eq(d('0.3'))).toBe(true);
		expect(memberA.active).toBe(true);

		expect(() => {
			conn!.db.insert(billMembers).values({ userId: alice.id, name: 'Alice' }).run();
		}).toThrow();

		// Same member name is allowed for a different user
		const [bobMember] = conn.db
			.insert(billMembers)
			.values({ userId: bob.id, name: 'Alice' })
			.returning()
			.all();
		expect(bobMember.id).toBeGreaterThan(0);

		const [cardXp] = conn.db
			.insert(billPaymentMethods)
			.values({
				userId: alice.id,
				name: 'Cartão XP',
				kind: 'CREDIT',
				ownerMemberId: memberA.id,
				closingDay: 10,
				dueDay: 17
			})
			.returning()
			.all();

		expect(() => {
			conn!.db
				.insert(billPaymentMethods)
				.values({
					userId: alice.id,
					name: 'Cartão XP',
					kind: 'CREDIT',
					ownerMemberId: memberA.id
				})
				.run();
		}).toThrow();

		const [template] = conn.db
			.insert(billRecurringTemplates)
			.values({
				userId: alice.id,
				name: 'Aluguel',
				dueDay: 5,
				amountMode: 'FIXED',
				defaultAmount: d('2000.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: memberA.id
			})
			.returning()
			.all();

		conn.db
			.insert(billRecurringTemplateParticipants)
			.values({ templateId: template.id, memberId: memberA.id, weight: ONE })
			.run();

		const month = toYearMonth('2026-12');
		const [cycle] = conn.db
			.insert(billCycles)
			.values({ userId: alice.id, referenceMonth: month })
			.returning()
			.all();

		expect(() => {
			conn!.db.insert(billCycles).values({ userId: alice.id, referenceMonth: month }).run();
		}).toThrow();

		conn.db
			.insert(billCycleMembers)
			.values({
				cycleId: cycle.id,
				memberId: memberA.id,
				income: d('5000.00'),
				incomeCapPercent: d('0.30'),
				participates: true
			})
			.run();

		const [plan] = conn.db
			.insert(billInstallmentPlans)
			.values({
				userId: alice.id,
				description: 'Geladeira',
				totalAmount: d('3000.00'),
				installmentCount: 3,
				purchaseDate: toIsoDate('2026-12-01'),
				firstReferenceMonth: month,
				paymentMethodId: cardXp.id,
				paidByMemberId: memberA.id
			})
			.returning()
			.all();

		conn.db
			.insert(billInstallmentPlanParticipants)
			.values({ planId: plan.id, memberId: memberA.id, weight: ONE })
			.run();

		const [entry] = conn.db
			.insert(billEntries)
			.values({
				userId: alice.id,
				referenceMonth: month,
				kind: 'EXPENSE',
				splitScope: 'SHARED',
				status: 'CONFIRMED',
				description: 'Geladeira (1/3)',
				date: toIsoDate('2026-12-01'),
				amount: d('1000.00'),
				paymentMethodId: cardXp.id,
				paidByMemberId: memberA.id,
				installmentPlanId: plan.id,
				installmentNumber: 1,
				installmentTotal: 3
			})
			.returning()
			.all();

		conn.db
			.insert(billEntryParticipants)
			.values({ entryId: entry.id, memberId: memberA.id, weight: ONE })
			.run();

		conn.db
			.insert(billCycleReports)
			.values({
				cycleId: cycle.id,
				reportVersion: 1,
				reportHtml: Buffer.from('<!doctype html><html><body>ok</body></html>', 'utf8'),
				entryCount: 1,
				totalSharedGross: d('1000.00'),
				totalPersonal: d('0.00'),
				cappedMemberNamesJson: '[]'
			})
			.run();

		expect(conn.sqlite.pragma('foreign_key_check')).toEqual([]);

		// Deleting Alice cascades all of Alice's bill_* rows cleanly without disturbing Bob
		conn.db.delete(users).where(eq(users.id, alice.id)).run();

		expect(conn.sqlite.pragma('foreign_key_check')).toEqual([]);
		expect(conn.db.select().from(billMembers).all()).toHaveLength(1);
		expect(conn.db.select().from(billPaymentMethods).all()).toHaveLength(0);
		expect(conn.db.select().from(billRecurringTemplates).all()).toHaveLength(0);
		expect(conn.db.select().from(billRecurringTemplateParticipants).all()).toHaveLength(0);
		expect(conn.db.select().from(billCycles).all()).toHaveLength(0);
		expect(conn.db.select().from(billCycleMembers).all()).toHaveLength(0);
		expect(conn.db.select().from(billInstallmentPlans).all()).toHaveLength(0);
		expect(conn.db.select().from(billInstallmentPlanParticipants).all()).toHaveLength(0);
		expect(conn.db.select().from(billEntries).all()).toHaveLength(0);
		expect(conn.db.select().from(billEntryParticipants).all()).toHaveLength(0);
		expect(conn.db.select().from(billCycleReports).all()).toHaveLength(0);
	});
});
