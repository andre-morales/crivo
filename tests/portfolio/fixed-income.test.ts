import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { brokers, indexRates } from '#lib/server/db/schema';
import {
	getFixedIncomeAssetDetail,
	listFixedIncomeAssets,
	listGlobalTransactions
} from '#lib/server/portfolio/fixed-income';
import {
	createFixedIncomeAssetFromForm,
	createMarketValuationFromForm,
	createRfTransactionFromForm,
	updateFixedIncomeAssetFromForm,
	updateRfTransactionFromForm
} from '#lib/server/portfolio/mutations';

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

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('creates a CRA IPCA+ asset, logs BUY/AMORTIZATION/COUPON/valuation, and computes Curva vs Mercado', () => {
		const broker = conn.db
			.insert(brokers)
			.values({ name: 'BTG Pactual' })
			.returning({ id: brokers.id })
			.get();

		// Seed monthly IPCA for Dec 2024 and Jan 2025 (CRA auto-anniversary day 15 with lag = 1
		// uses Dec 2024 for (Jan 15, Feb 15] and Jan 2025 for (Feb 15, Mar 15])
		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'IPCA',
					date: '2024-12-01',
					value: '0.004',
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				},
				{
					indexName: 'IPCA',
					date: '2025-01-01',
					value: '0.005',
					periodType: 'MONTHLY',
					source: 'BCB_SGS'
				}
			])
			.run();

		const created = createFixedIncomeAssetFromForm(
			conn.db,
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
		const buyRes = createRfTransactionFromForm(
			conn.db,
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
		const amortRes = createRfTransactionFromForm(
			conn.db,
			assetId,
			makeFormData({
				type: 'AMORTIZATION',
				date: '2025-02-14',
				grossAmount: '2000'
			})
		);
		expect(amortRes.ok).toBe(true);

		const couponRes = createRfTransactionFromForm(
			conn.db,
			assetId,
			makeFormData({
				type: 'COUPON',
				date: '2025-02-14',
				grossAmount: '100'
			})
		);
		expect(couponRes.ok).toBe(true);

		// Oversell must be rejected before insert
		const badSell = createRfTransactionFromForm(
			conn.db,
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
			conn.db,
			assetId,
			makeFormData({
				date: '2025-02-28',
				unitPrice: '820',
				notes: 'Extrato BTG'
			})
		);
		expect(valRes.ok).toBe(true);

		const detail = getFixedIncomeAssetDetail(conn.db, assetId, '2025-02-28');
		expect(detail).not.toBeNull();
		expect(detail!.asset.taxRegime).toBe('EXEMPT');
		expect(detail!.terms.rateFormatted).toBe('IPCA + 6,50% a.a.');
		expect(detail!.terms.anniversaryDay).toBeNull();
		expect(detail!.terms.effectiveAnniversaryLabel).toBe('dia 15 (auto)');
		expect(detail!.position).not.toBeNull();
		expect(detail!.position!.isEstimated).toBe(false);
		expect(detail!.position!.openQuantity).toBe('10');
		expect(detail!.position!.remainingCostBasisFormatted).toContain('8.000,00');
		expect(detail!.position!.totalCashReceivedNetFormatted).toContain('2.100,00');
		expect(detail!.position!.market?.totalValueFormatted).toContain('8.200,00');
		expect(detail!.position!.totalReturnCurveSign).toBe(1);
		expect(detail!.asset.brokerName).toBe('BTG Pactual');
		expect(detail!.position!.lots).toHaveLength(1);
		expect(detail!.position!.xirrCurveGrossFormatted).not.toBeNull();
		expect(detail!.projection).not.toBeNull();
		expect(detail!.projection!.targetDate).toBe('2030-05-15');
		expect(detail!.projection!.assumedIndexLabel).toContain('IPCA');

		const list = listFixedIncomeAssets(conn.db, '2025-02-28');
		expect(list).toHaveLength(1);
		expect(list[0].brokerName).toBe('BTG Pactual');
		expect(list[0].marketValueFormatted).toContain('8.200,00');

		const globalTxs = listGlobalTransactions(conn.db);
		expect(globalTxs).toHaveLength(3);
		expect(globalTxs[0].assetName).toBe('CRA JBS 2030');

		// Full in-place asset update preserves existing transactions and valuations
		const updateRes = updateFixedIncomeAssetFromForm(
			conn.db,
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
		const updatedDetail = getFixedIncomeAssetDetail(conn.db, assetId, '2025-02-28');
		expect(updatedDetail!.asset.name).toBe('CRA JBS 2030 (Atualizado)');
		expect(updatedDetail!.terms.rateFormatted).toBe('IPCA + 6,75% a.a.');
		expect(updatedDetail!.terms.anniversaryDay).toBe(15);
		expect(updatedDetail!.terms.indexLagMonths).toBe(0);
		expect(updatedDetail!.transactions).toHaveLength(3);
	});

	it('derives anniversaryDay dynamically from BUY date on a CDB IPCA+ without mutating DB', () => {
		const created = createFixedIncomeAssetFromForm(
			conn.db,
			makeFormData({
				name: 'CDB Banco X IPCA+',
				rfType: 'CDB',
				indexer: 'IPCA_PLUS',
				ratePercent: '9,10'
			})
		);
		expect(created.ok).toBe(true);
		if (!created.ok) return;

		const beforeBuy = getFixedIncomeAssetDetail(conn.db, created.data.id, '2026-07-09');
		expect(beforeBuy!.terms.anniversaryDay).toBeNull();
		expect(beforeBuy!.terms.effectiveAnniversaryLabel).toBe('mês civil (fallback)');

		const buyRes = createRfTransactionFromForm(
			conn.db,
			created.data.id,
			makeFormData({
				type: 'BUY',
				date: '2026-07-09',
				quantity: '1',
				grossAmount: '4678,67'
			})
		);
		expect(buyRes.ok).toBe(true);

		const afterBuy = getFixedIncomeAssetDetail(conn.db, created.data.id, '2026-07-09');
		expect(afterBuy!.terms.anniversaryDay).toBeNull();
		expect(afterBuy!.terms.effectiveAnniversaryLabel).toBe('dia 9 (auto — compra)');
		expect(afterBuy!.terms.indexLagMonths).toBe(0);

		// Edit the BUY in place and also verify editing cannot create an invalid oversell
		const buyTxId = afterBuy!.transactions[0].id;
		const sellRes = createRfTransactionFromForm(
			conn.db,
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
		const invalidEdit = updateRfTransactionFromForm(
			conn.db,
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
		const validEdit = updateRfTransactionFromForm(
			conn.db,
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

		const afterEdit = getFixedIncomeAssetDetail(conn.db, created.data.id, '2026-07-12');
		expect(afterEdit!.position!.totalInvestedFormatted).toContain('4.700,00');
		expect(afterEdit!.terms.effectiveAnniversaryLabel).toBe('dia 12 (auto — compra)');
		expect(afterEdit!.transactions.find((t) => t.id === buyTxId)?.notes).toBe('Valor ajustado');
	});

	it('evaluates CDI_PLUS with REGRESSIVE_RF and serializes Bruto vs. Líquido metrics', () => {
		conn.db
			.insert(indexRates)
			.values([
				{
					indexName: 'CDI',
					date: '2025-01-03',
					value: '0.0005',
					periodType: 'DAILY',
					source: 'BCB_SGS'
				}
			])
			.run();

		const created = createFixedIncomeAssetFromForm(
			conn.db,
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

		const buyRes = createRfTransactionFromForm(
			conn.db,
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
			conn.db,
			created.data.id,
			makeFormData({
				date: '2025-06-01',
				unitPrice: '1100'
			})
		);
		expect(valRes.ok).toBe(true);

		const detail = getFixedIncomeAssetDetail(conn.db, created.data.id, '2025-06-01');
		expect(detail?.position).not.toBeNull();
		// 150 days -> 22.5% IR; Market = 11,000, IR = 225, Net = 10,775
		expect(detail!.position!.lots[0].irRateFormatted).toContain('22,5%');
		expect(detail!.position!.market!.estimatedIrFormatted).toContain('225,00');
		expect(detail!.position!.market!.netValueFormatted).toContain('10.775,00');
		expect(detail!.position!.netCurveValueFormatted).not.toBe(
			detail!.position!.curveValueFormatted
		);

		const list = listFixedIncomeAssets(conn.db, '2025-06-01');
		expect(list[0].netMarketValueFormatted).toContain('10.775,00');
	});

	it('projects forward to maturity with regressive IR step-down and supports custom target dates', () => {
		const created = createFixedIncomeAssetFromForm(
			conn.db,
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

		const buyRes = createRfTransactionFromForm(
			conn.db,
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
		const detail = getFixedIncomeAssetDetail(conn.db, created.data.id, '2025-06-01');
		expect(detail!.position!.lots[0].irRateFormatted).toContain('22,5%');
		expect(detail!.isCustomProjectionTarget).toBe(false);
		expect(detail!.projection).not.toBeNull();
		expect(detail!.projection!.lots[0].irRateAtTargetFormatted).toContain('15,0%');
		expect(detail!.projection!.projectedNetValueFormatted).not.toBe(
			detail!.projection!.projectedGrossValueFormatted
		);

		const customDetail = getFixedIncomeAssetDetail(
			conn.db,
			created.data.id,
			'2025-06-01',
			'2026-06-01'
		);
		expect(customDetail!.isCustomProjectionTarget).toBe(true);
		expect(customDetail!.projection!.targetDate).toBe('2026-06-01');
		expect(customDetail!.projection!.lots[0].irRateAtTargetFormatted).toContain('17,5%');

		const pastTarget = getFixedIncomeAssetDetail(
			conn.db,
			created.data.id,
			'2025-06-01',
			'2025-06-01'
		);
		expect(pastTarget!.projection).toBeNull();
	});
});
