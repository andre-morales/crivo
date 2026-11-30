import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import { registerUser } from '#lib/server/auth/session';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import {
	getAssetDetail,
	listAllAssets,
	listAssetOptions,
	listGlobalTransactions
} from '#lib/server/portfolio/assets';
import { getPortfolioDashboard } from '#lib/server/portfolio/dashboard';
import { getFixedIncomeAssetDetail } from '#lib/server/portfolio/fixed-income';
import {
	createAssetFromForm,
	createFixedIncomeAssetFromForm,
	createMarketValuationFromForm,
	createTransactionFromForm,
	deleteAsset,
	deleteMarketValuation,
	deleteTransaction,
	updateAssetFromForm,
	updateFixedIncomeAssetFromForm,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import {
	createBroker,
	deleteBroker,
	listBrokers,
	listProjectionAssumptions,
	saveProjectionAssumptions
} from '#lib/server/portfolio/settings';
import { toIsoDate } from '#lib/utils/date.ts';

/**
 * Helper to build FormData from a plain key/value object.
 */
function makeFormData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('multi-user portfolio isolation', () => {
	let conn: DbConnection;
	let alice: UserDb;
	let bob: UserDb;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const regA = registerUser(conn.db, 'alice', 'alice-pass');
		const regB = registerUser(conn.db, 'bob', 'bob-pass');
		if (!regA.ok || !regB.ok) throw new Error('Failed to create test users');
		alice = { db: conn.db, userId: regA.data.id };
		bob = { db: conn.db, userId: regB.data.id };
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('isolates reads, writes, and deletes across users', () => {
		// Same broker name allowed for both users
		expect(createBroker(alice, { name: 'BTG Pactual', notes: 'Alice' }).ok).toBe(true);
		expect(createBroker(bob, { name: 'BTG Pactual', notes: 'Bob' }).ok).toBe(true);

		const aliceBrokers = listBrokers(alice);
		const bobBrokers = listBrokers(bob);
		expect(aliceBrokers).toHaveLength(1);
		expect(bobBrokers).toHaveLength(1);
		expect(aliceBrokers[0].notes).toBe('Alice');
		expect(bobBrokers[0].notes).toBe('Bob');

		// User B cannot delete User A's broker
		expect(deleteBroker(bob, aliceBrokers[0].id)).toBe(false);
		expect(listBrokers(alice)).toHaveLength(1);

		// User B cannot attach User A's broker to their asset
		const crossBrokerAsset = createAssetFromForm(
			bob,
			makeFormData({
				assetClass: 'FII',
				name: 'FII Bob',
				ticker: 'HGLG11',
				brokerId: String(aliceBrokers[0].id)
			})
		);
		expect(crossBrokerAsset.ok).toBe(false);

		// Create RF & FII assets for Alice
		const aliceRf = createFixedIncomeAssetFromForm(
			alice,
			makeFormData({
				name: 'CDB Alice',
				brokerId: String(aliceBrokers[0].id),
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				indexer: 'PRE',
				ratePercent: '12,00'
			})
		);
		const aliceFii = createAssetFromForm(
			alice,
			makeFormData({
				assetClass: 'FII',
				name: 'FII Alice',
				ticker: 'MXRF11'
			})
		);
		expect(aliceRf.ok && aliceFii.ok).toBe(true);
		if (!aliceRf.ok || !aliceFii.ok) return;

		expect(
			createTransactionFromForm(
				alice,
				aliceRf.data.id,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '10', grossAmount: '10000' })
			).ok
		).toBe(true);
		expect(
			createMarketValuationFromForm(
				alice,
				aliceFii.data.id,
				makeFormData({ date: '2025-02-01', unitPrice: '10,50' })
			).ok
		).toBe(true);

		saveProjectionAssumptions(alice, { CDI: d('0.13'), SELIC: d('0.1325'), IPCA: d('0.05') });

		// Bob sees zero of Alice's portfolio data and keeps default assumptions
		expect(listAllAssets(bob, toIsoDate('2025-06-01'))).toEqual([]);
		expect(listAssetOptions(bob)).toEqual([]);
		expect(listGlobalTransactions(bob)).toEqual([]);
		expect(getPortfolioDashboard(bob, toIsoDate('2025-06-01')).totalAssetCount).toBe(0);
		expect(getAssetDetail(bob, aliceRf.data.id, toIsoDate('2025-06-01'))).toBeNull();
		expect(getAssetDetail(bob, aliceFii.data.id, toIsoDate('2025-06-01'))).toBeNull();
		expect(getFixedIncomeAssetDetail(bob, aliceRf.data.id, toIsoDate('2025-06-01'))).toBeNull();
		expect(
			listProjectionAssumptions(bob)
				.find((a) => a.indexName === 'CDI')
				?.annualRate.toFixed()
		).toBe('0.115');

		const aliceTxs = listGlobalTransactions(alice);
		const aliceFiiDetail = getAssetDetail(alice, aliceFii.data.id, toIsoDate('2025-06-01'));
		expect(aliceTxs).toHaveLength(1);
		expect(aliceFiiDetail?.valuations).toHaveLength(1);
		const txId = aliceTxs[0].id;
		const valId = aliceFiiDetail!.valuations[0].id;

		// Bob cannot mutate or delete any of Alice's entities
		expect(
			updateAssetFromForm(
				bob,
				aliceFii.data.id,
				makeFormData({ name: 'Hacked', ticker: 'MXRF11', taxRegime: 'FII' })
			).ok
		).toBe(false);
		expect(
			updateFixedIncomeAssetFromForm(
				bob,
				aliceRf.data.id,
				makeFormData({
					name: 'Hacked RF',
					rfType: 'CDB',
					taxRegime: 'REGRESSIVE_RF',
					indexer: 'PRE',
					ratePercent: '1,00'
				})
			).ok
		).toBe(false);
		expect(
			createTransactionFromForm(
				bob,
				aliceRf.data.id,
				makeFormData({ type: 'BUY', date: '2025-02-01', quantity: '1', grossAmount: '1000' })
			).ok
		).toBe(false);
		expect(
			updateTransactionFromForm(
				bob,
				aliceRf.data.id,
				txId,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '1', grossAmount: '1000' })
			).ok
		).toBe(false);
		expect(
			createMarketValuationFromForm(
				bob,
				aliceFii.data.id,
				makeFormData({ date: '2025-03-01', unitPrice: '1,00' })
			).ok
		).toBe(false);

		expect(deleteTransaction(bob, txId)).toBe(false);
		expect(deleteTransaction(bob, txId, aliceRf.data.id)).toBe(false);
		expect(deleteMarketValuation(bob, valId, aliceFii.data.id)).toBe(false);
		expect(deleteAsset(bob, aliceRf.data.id)).toBe(false);

		// Alice's data remains completely intact
		expect(listAllAssets(alice, toIsoDate('2025-06-01'))).toHaveLength(2);
		expect(listGlobalTransactions(alice)).toHaveLength(1);
		expect(
			getAssetDetail(alice, aliceFii.data.id, toIsoDate('2025-06-01'))?.valuations
		).toHaveLength(1);
	});
});
