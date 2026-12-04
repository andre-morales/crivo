import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { brokers, indexRates, users } from '#lib/server/db/schema';
import { getFixedIncomeAssetDetail } from '#lib/server/portfolio/fixed-income';
import { listAllAssets, listGlobalTransactions } from '#lib/server/portfolio/assets';
import {
	createFixedIncomeAssetFromForm,
	createMarketValuationFromForm,
	createTransactionFromForm,
	updateFixedIncomeAssetFromForm,
	updateTransactionFromForm
} from '#lib/server/portfolio/mutations';
import { toIsoDate } from '#lib/utils/date.ts';

/**
 * Helper to build FormData from a plain key/value object in integration tests.
 */
function makeFormData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('Fixed income vertical slice integration', () => {
	let conn: DbConnection;
	let ctx: UserDb;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const user = conn.db
			.insert(users)
			.values({ username: 'tester', passwordHash: 'scrypt:00:00' })
			.returning({ id: users.id })
			.get();
		ctx = { db: conn.db, userId: user.id };
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('creates a CRA IPCA+ asset, logs BUY/AMORTIZATION/COUPON/valuation, and computes Curva vs Mercado', () => {
		const broker = conn.db
			.insert(brokers)
			.values({ userId: ctx.userId, name: 'BTG Pactual' })
			.returning({ id: brokers.id })
			.get();

		// Seed monthly IPCA for Dec 2024 and Jan 2025 (CRA auto-anniversary day 15 with lag = 1
		// uses Dec 2024 for (Jan 15, Feb 15] and Jan 2025 for (Feb 15, Mar 15])
		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'IPCA',
					date: toIsoDate('2024-12-01'),
					value: d('0.004'),
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				},
				{
					indexName: 'IPCA',
					date: toIsoDate('2025-01-01'),
					value: d('0.005'),
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				}
			])
			.run();

		const created = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CRA JBS 2030',
				brokerId: String(broker.id),
				rfType: 'CRA',
				indexer: 'IPCA_PLUS',
				ratePercent: '6,50',
				indexLagMonths: '1',
				issuer: 'JBS',
				maturityDate: '2030-05-15'
			})
		);
		expect(created.ok).toBe(true);
		if (!created.ok) return;

		const assetId = created.data.id;

		// BUY 10 units @ 1000 = 10,000 (derived grossAmount from qty * PU)
		const buyRes = createTransactionFromForm(
			ctx,
			assetId,
			makeFormData({
				type: 'BUY',
				date: '2025-01-31',
				quantity: '10',
				unitPrice: '1000'
			})
		);
		expect(buyRes.ok).toBe(true);

		// AMORTIZATION of R$ 2,000 and COUPON of R$ 100 mid-month
		const amortRes = createTransactionFromForm(
			ctx,
			assetId,
			makeFormData({
				type: 'AMORTIZATION',
				date: '2025-02-14',
				grossAmount: '2000'
			})
		);
		expect(amortRes.ok).toBe(true);

		const couponRes = createTransactionFromForm(
			ctx,
			assetId,
			makeFormData({
				type: 'COUPON',
				date: '2025-02-14',
				grossAmount: '100'
			})
		);
		expect(couponRes.ok).toBe(true);

		// Oversell must be rejected before insert
		const badSell = createTransactionFromForm(
			ctx,
			assetId,
			makeFormData({
				type: 'SELL',
				date: '2025-02-20',
				quantity: '15',
				grossAmount: '15000'
			})
		);
		expect(badSell.ok).toBe(false);

		// Market PU on 2025-02-28: R$ 820 -> market value = R$ 8,200
		const valRes = createMarketValuationFromForm(
			ctx,
			assetId,
			makeFormData({
				date: '2025-02-28',
				unitPrice: '820',
				notes: 'Extrato BTG'
			})
		);
		expect(valRes.ok).toBe(true);

		const detail = getFixedIncomeAssetDetail(ctx, assetId, toIsoDate('2025-02-28'));
		expect(detail).not.toBeNull();
		expect(detail!.asset.taxRegime).toBe('EXEMPT');
		expect(detail!.terms.rate.toFixed()).toBe('0.065');
		expect(detail!.terms.anniversaryDay).toBeNull();
		expect(detail!.terms.effectiveAnniversaryLabel).toBe('dia 15 (auto)');
		expect(detail!.position).not.toBeNull();
		expect(detail!.position!.curve.isEstimated).toBe(false);
		expect(detail!.position!.ledger.openQuantity.eq('10')).toBe(true);
		expect(detail!.position!.ledger.remainingCostBasis.eq('8000')).toBe(true);
		expect(detail!.position!.ledger.totalCashReceivedNet.eq('2100')).toBe(true);
		expect(detail!.position!.market!.grossValue.eq('8200')).toBe(true);
		expect(detail!.position!.curve.totalReturnGross.isPositive()).toBe(true);
		expect(detail!.asset.brokerName).toBe('BTG Pactual');
		expect(detail!.position!.lots).toHaveLength(1);
		expect(detail!.position!.curve.xirrGross).not.toBeNull();
		expect(detail!.projection).not.toBeNull();
		expect(detail!.projection!.targetDate).toBe('2030-05-15');
		expect(detail!.projection!.assumedIndex?.indexName).toBe('IPCA');

		const list = listAllAssets(ctx, toIsoDate('2025-02-28'));
		expect(list).toHaveLength(1);
		expect(list[0].brokerName).toBe('BTG Pactual');
		expect(list[0].market!.grossValue.eq('8200')).toBe(true);

		const globalTxs = listGlobalTransactions(ctx);
		expect(globalTxs).toHaveLength(3);
		expect(globalTxs[0].assetName).toBe('CRA JBS 2030');

		// Full in-place asset update preserves existing transactions and valuations
		const updateRes = updateFixedIncomeAssetFromForm(
			ctx,
			assetId,
			makeFormData({
				name: 'CRA JBS 2030 (Atualizado)',
				rfType: 'CRA',
				indexer: 'IPCA_PLUS',
				ratePercent: '6,75',
				taxRegime: 'EXEMPT',
				anniversaryDay: '15',
				indexLagMonths: '0',
				issuer: 'JBS S.A.',
				maturityDate: '2030-05-15'
			})
		);
		expect(updateRes.ok).toBe(true);
		const updatedDetail = getFixedIncomeAssetDetail(ctx, assetId, toIsoDate('2025-02-28'));
		expect(updatedDetail!.asset.name).toBe('CRA JBS 2030 (Atualizado)');
		expect(updatedDetail!.terms.rate.toFixed()).toBe('0.0675');
		expect(updatedDetail!.terms.anniversaryDay).toBe(15);
		expect(updatedDetail!.terms.indexLagMonths).toBe(0);
		expect(updatedDetail!.transactions).toHaveLength(3);
	});

	it('derives anniversaryDay dynamically from BUY date on a CDB IPCA+ without mutating DB', () => {
		const created = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Banco X IPCA+',
				rfType: 'CDB',
				indexer: 'IPCA_PLUS',
				ratePercent: '9,10'
			})
		);
		expect(created.ok).toBe(true);
		if (!created.ok) return;

		const beforeBuy = getFixedIncomeAssetDetail(ctx, created.data.id, toIsoDate('2026-07-09'));
		expect(beforeBuy!.terms.anniversaryDay).toBeNull();
		expect(beforeBuy!.terms.effectiveAnniversaryLabel).toBe('mês civil (fallback)');

		const buyRes = createTransactionFromForm(
			ctx,
			created.data.id,
			makeFormData({
				type: 'BUY',
				date: '2026-07-09',
				quantity: '1',
				grossAmount: '4678,67'
			})
		);
		expect(buyRes.ok).toBe(true);

		const afterBuy = getFixedIncomeAssetDetail(ctx, created.data.id, toIsoDate('2026-07-09'));
		expect(afterBuy!.terms.anniversaryDay).toBeNull();
		expect(afterBuy!.terms.effectiveAnniversaryLabel).toBe('dia 9 (auto — compra)');
		expect(afterBuy!.terms.indexLagMonths).toBe(0);

		// Edit the BUY in place and also verify editing cannot create an invalid oversell
		const buyTxId = afterBuy!.transactions[0].id;
		const sellRes = createTransactionFromForm(
			ctx,
			created.data.id,
			makeFormData({
				type: 'SELL',
				date: '2026-08-10',
				quantity: '0.5',
				grossAmount: '2400'
			})
		);
		expect(sellRes.ok).toBe(true);

		// Reducing BUY quantity below already-sold 0.5 must be rejected
		const invalidEdit = updateTransactionFromForm(
			ctx,
			created.data.id,
			buyTxId,
			makeFormData({
				type: 'BUY',
				date: '2026-07-09',
				quantity: '0.3',
				grossAmount: '1500'
			})
		);
		expect(invalidEdit.ok).toBe(false);

		// Valid edit updates date, grossAmount & notes, and dynamically updates derived anniversary day
		const validEdit = updateTransactionFromForm(
			ctx,
			created.data.id,
			buyTxId,
			makeFormData({
				type: 'BUY',
				date: '2026-07-12',
				quantity: '1',
				grossAmount: '4700',
				notes: 'Valor ajustado'
			})
		);
		expect(validEdit.ok).toBe(true);

		const afterEdit = getFixedIncomeAssetDetail(ctx, created.data.id, toIsoDate('2026-07-12'));
		expect(afterEdit!.position!.ledger.totalInvested.eq('4700')).toBe(true);
		expect(afterEdit!.terms.effectiveAnniversaryLabel).toBe('dia 12 (auto — compra)');
		expect(afterEdit!.transactions.find((t) => t.id === buyTxId)?.notes).toBe('Valor ajustado');
	});

	it('evaluates CDI_PLUS with REGRESSIVE_RF and serializes Bruto vs. Líquido metrics', () => {
		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'CDI',
					date: toIsoDate('2025-01-03'),
					value: d('0.0005'),
					periodType: 'DAILY',
					source: 'BCB_SGS'
				}
			])
			.run();

		const created = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Banco Inter CDI+2%',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				indexer: 'CDI_PLUS',
				ratePercent: '2,00'
			})
		);
		expect(created.ok).toBe(true);
		if (!created.ok) return;

		const buyRes = createTransactionFromForm(
			ctx,
			created.data.id,
			makeFormData({
				type: 'BUY',
				date: '2025-01-02',
				quantity: '10',
				grossAmount: '10000'
			})
		);
		expect(buyRes.ok).toBe(true);

		const valRes = createMarketValuationFromForm(
			ctx,
			created.data.id,
			makeFormData({
				date: '2025-06-01',
				unitPrice: '1100'
			})
		);
		expect(valRes.ok).toBe(true);

		const detail = getFixedIncomeAssetDetail(ctx, created.data.id, toIsoDate('2025-06-01'));
		expect(detail?.position).not.toBeNull();
		// 150 days -> 22.5% IR; Market = 11,000, IR = 225, Net = 10,775
		expect(detail!.position!.lots[0].irRate.eq('0.225')).toBe(true);
		expect(detail!.position!.market!.estimatedIr.eq('225')).toBe(true);
		expect(detail!.position!.market!.netValue.eq('10775')).toBe(true);
		expect(detail!.position!.curve.netValue.eq(detail!.position!.curve.grossValue)).toBe(false);

		const list = listAllAssets(ctx, toIsoDate('2025-06-01'));
		expect(list[0].market!.netValue.eq('10775')).toBe(true);
	});

	it('projects forward to maturity with regressive IR step-down and supports custom target dates', () => {
		const created = createFixedIncomeAssetFromForm(
			ctx,
			makeFormData({
				name: 'CDB Pré 12% 2028',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				indexer: 'PRE',
				ratePercent: '12,00',
				maturityDate: '2028-01-03'
			})
		);
		expect(created.ok).toBe(true);
		if (!created.ok) return;

		const buyRes = createTransactionFromForm(
			ctx,
			created.data.id,
			makeFormData({
				type: 'BUY',
				date: '2025-01-02',
				quantity: '10',
				grossAmount: '10000'
			})
		);
		expect(buyRes.ok).toBe(true);

		// Held 150 days on 2025-06-01 (22.5% today), but > 720 days at maturity (15.0%)
		const detail = getFixedIncomeAssetDetail(ctx, created.data.id, toIsoDate('2025-06-01'));
		expect(detail!.position!.lots[0].irRate.eq('0.225')).toBe(true);
		expect(detail!.isCustomProjectionTarget).toBe(false);
		expect(detail!.projection).not.toBeNull();
		expect(detail!.projection!.lots[0].irRateAtTarget.eq('0.15')).toBe(true);
		expect(detail!.projection!.projectedNetValue.eq(detail!.projection!.projectedGrossValue)).toBe(
			false
		);

		const customDetail = getFixedIncomeAssetDetail(
			ctx,
			created.data.id,
			toIsoDate('2025-06-01'),
			toIsoDate('2026-06-01')
		);
		expect(customDetail!.isCustomProjectionTarget).toBe(true);
		expect(customDetail!.projection!.targetDate).toBe('2026-06-01');
		expect(customDetail!.projection!.lots[0].irRateAtTarget.eq('0.175')).toBe(true);

		const pastTarget = getFixedIncomeAssetDetail(
			ctx,
			created.data.id,
			toIsoDate('2025-06-01'),
			toIsoDate('2025-06-01')
		);
		expect(pastTarget!.projection).toBeNull();
	});
});
