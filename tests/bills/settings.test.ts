import { afterEach, describe, expect, it } from 'vitest';
import { toYearMonth } from '#lib/bills/year-month';
import { d, ONE } from '#lib/finance/decimal';
import {
	createBillMember,
	createPaymentMethod,
	deleteBillMember,
	deletePaymentMethod,
	listBillMembers,
	listPaymentMethods,
	setBillMemberActive,
	setPaymentMethodActive,
	updateBillMember,
	updatePaymentMethod
} from '#lib/server/bills/settings';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { billEntries, users } from '#lib/server/db/schema';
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

describe('bills settings CRUD & tenant isolation', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('manages family members and enforces duplicate, active toggle, and reference guards', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn, 'alice');

		expect(
			createBillMember(ctx, {
				name: 'Alice',
				defaultIncome: d('5000'),
				incomeCapPercent: d('0.30'),
				defaultWeight: ONE,
				notes: 'Titular'
			})
		).toEqual({ ok: true });

		expect(
			createBillMember(ctx, {
				name: 'Alice',
				defaultIncome: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				notes: null
			}).ok
		).toBe(false);

		expect(
			createBillMember(ctx, {
				name: 'Diego',
				defaultIncome: d('1200'),
				incomeCapPercent: d('0.25'),
				defaultWeight: ONE,
				notes: null
			})
		).toEqual({ ok: true });

		let members = listBillMembers(ctx);
		expect(members.map((m) => m.name)).toEqual(['Alice', 'Diego']);

		const diego = members.find((m) => m.name === 'Diego')!;
		expect(
			updateBillMember(ctx, diego.id, {
				name: 'Diego Jr',
				defaultIncome: d('1500'),
				incomeCapPercent: d('0.30'),
				defaultWeight: d('1.5'),
				notes: 'Atualizado'
			})
		).toEqual({ ok: true });

		expect(setBillMemberActive(ctx, diego.id, false)).toBe(true);
		members = listBillMembers(ctx);
		// Active members come first, inactive follow
		expect(members.map((m) => [m.name, m.active])).toEqual([
			['Alice', true],
			['Diego Jr', false]
		]);

		// Reference Alice via a payment method -> Alice cannot be deleted, Diego Jr can
		const alice = members.find((m) => m.name === 'Alice')!;
		expect(
			createPaymentMethod(ctx, {
				name: 'Cartão XP',
				kind: 'CREDIT_CARD',
				ownerMemberId: alice.id,
				closingDay: 10,
				dueDay: 17,
				notes: null
			})
		).toEqual({ ok: true });

		expect(deleteBillMember(ctx, alice.id).ok).toBe(false);
		expect(deleteBillMember(ctx, diego.id)).toEqual({ ok: true });
		expect(listBillMembers(ctx)).toHaveLength(1);
	});

	it('manages payment methods, guards against referenced deletion, and isolates tenants', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const aliceCtx = createTestUserDb(conn, 'alice');
		const bobCtx = createTestUserDb(conn, 'bob');

		createBillMember(aliceCtx, {
			name: 'Alice',
			defaultIncome: null,
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});
		createBillMember(bobCtx, {
			name: 'Bob',
			defaultIncome: null,
			incomeCapPercent: null,
			defaultWeight: ONE,
			notes: null
		});

		const [aliceMember] = listBillMembers(aliceCtx);
		const [bobMember] = listBillMembers(bobCtx);

		// Bob cannot create a payment method pointing to Alice's member
		expect(
			createPaymentMethod(bobCtx, {
				name: 'Cartão Invasor',
				kind: 'CREDIT_CARD',
				ownerMemberId: aliceMember.id,
				closingDay: null,
				dueDay: null,
				notes: null
			}).ok
		).toBe(false);

		expect(
			createPaymentMethod(aliceCtx, {
				name: 'VR Alelo',
				kind: 'BENEFIT_CARD',
				ownerMemberId: aliceMember.id,
				closingDay: null,
				dueDay: null,
				notes: 'Mercado'
			})
		).toEqual({ ok: true });

		const [alelo] = listPaymentMethods(aliceCtx);
		expect(alelo.ownerMemberName).toBe('Alice');
		expect(listPaymentMethods(bobCtx)).toEqual([]);

		// Bob cannot update, toggle, or delete Alice's member or payment method
		expect(
			updateBillMember(bobCtx, aliceMember.id, {
				name: 'Hacked',
				defaultIncome: null,
				incomeCapPercent: null,
				defaultWeight: ONE,
				notes: null
			}).ok
		).toBe(false);
		expect(setBillMemberActive(bobCtx, aliceMember.id, false)).toBe(false);
		expect(deleteBillMember(bobCtx, aliceMember.id).ok).toBe(false);
		expect(
			updatePaymentMethod(bobCtx, alelo.id, {
				name: 'Hacked Card',
				kind: 'BANK_ACCOUNT',
				ownerMemberId: bobMember.id,
				closingDay: null,
				dueDay: null,
				notes: null
			}).ok
		).toBe(false);
		expect(setPaymentMethodActive(bobCtx, alelo.id, false)).toBe(false);
		expect(deletePaymentMethod(bobCtx, alelo.id).ok).toBe(false);

		// Alice can update and toggle her own payment method
		expect(
			updatePaymentMethod(aliceCtx, alelo.id, {
				name: 'VR/VA Alelo',
				kind: 'BENEFIT_CARD',
				ownerMemberId: aliceMember.id,
				closingDay: null,
				dueDay: null,
				notes: 'Atualizado'
			})
		).toEqual({ ok: true });
		expect(setPaymentMethodActive(aliceCtx, alelo.id, false)).toBe(true);

		// When an entry references the payment method, hard delete is blocked
		conn.db
			.insert(billEntries)
			.values({
				userId: aliceCtx.userId,
				referenceMonth: toYearMonth('2026-12'),
				kind: 'DIRECT_EXPENSE',
				splitScope: 'SHARED',
				status: 'CONFIRMED',
				description: 'Mercado',
				date: toIsoDate('2026-12-04'),
				amount: d('200.00'),
				paymentMethodId: alelo.id,
				paidByMemberId: aliceMember.id
			})
			.run();

		expect(deletePaymentMethod(aliceCtx, alelo.id).ok).toBe(false);
	});
});
