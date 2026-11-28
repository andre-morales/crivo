import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sum, ZERO } from '#lib/finance/decimal';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import { getAssetDetail, listAllAssets } from '#lib/server/portfolio/assets';
import { getPortfolioDashboard } from '#lib/server/portfolio/dashboard';
import {
	createAssetFromForm,
	createMarketValuationFromForm,
	createTransactionFromForm,
	updateAssetFromForm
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

describe('Multi-class portfolio integration (FII, ETF, Fundo, Ação)', () => {
	let conn: DbConnection;

	beforeEach(() => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
	});

	afterEach(() => {
		conn.sqlite.close();
	});

	it('creates FII, ETF, Fundo (with come-cotas), and Ação (with split & JCP) and consolidates on Dashboard', () => {
		// 1. FII (HGLG11)
		const fii = createAssetFromForm(
			conn.db,
			makeFormData({
				assetClass: 'FII',
				name: 'CSHG Logística',
				ticker: 'hglg11'
			})
		);
		expect(fii.ok).toBe(true);
		if (!fii.ok) return;

		expect(
			createTransactionFromForm(
				conn.db,
				fii.data.id,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '100', unitPrice: '150' })
			).ok
		).toBe(true);
		expect(
			createTransactionFromForm(
				conn.db,
				fii.data.id,
				makeFormData({ type: 'DIVIDEND', date: '2025-02-15', grossAmount: '110' })
			).ok
		).toBe(true);
		expect(
			createMarketValuationFromForm(
				conn.db,
				fii.data.id,
				makeFormData({ date: '2025-06-01', unitPrice: '160' })
			).ok
		).toBe(true);

		// 2. ETF (IVVB11)
		const etf = createAssetFromForm(
			conn.db,
			makeFormData({
				assetClass: 'ETF',
				name: 'iShares S&P 500',
				ticker: 'ivvb11'
			})
		);
		expect(etf.ok).toBe(true);
		if (!etf.ok) return;

		expect(
			createTransactionFromForm(
				conn.db,
				etf.data.id,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '50', grossAmount: '15000' })
			).ok
		).toBe(true);

		// 3. Fundo (with COME_COTAS)
		const fundo = createAssetFromForm(
			conn.db,
			makeFormData({
				assetClass: 'FUNDO',
				name: 'Fundo Multimercado XYZ',
				taxRegime: 'FUND_LONG'
			})
		);
		expect(fundo.ok).toBe(true);
		if (!fundo.ok) return;

		expect(
			createTransactionFromForm(
				conn.db,
				fundo.data.id,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '1000', grossAmount: '10000' })
			).ok
		).toBe(true);
		expect(
			createTransactionFromForm(
				conn.db,
				fundo.data.id,
				makeFormData({
					type: 'COME_COTAS',
					date: '2025-05-30',
					quantity: '20',
					taxAmount: '220'
				})
			).ok
		).toBe(true);

		// 4. Ação (with SPLIT & JCP)
		const acao = createAssetFromForm(
			conn.db,
			makeFormData({
				assetClass: 'ACAO',
				name: 'Itaú Unibanco',
				ticker: 'itub4'
			})
		);
		expect(acao.ok).toBe(true);
		if (!acao.ok) return;

		expect(
			createTransactionFromForm(
				conn.db,
				acao.data.id,
				makeFormData({ type: 'BUY', date: '2025-01-02', quantity: '100', grossAmount: '3000' })
			).ok
		).toBe(true);
		expect(
			createTransactionFromForm(
				conn.db,
				acao.data.id,
				makeFormData({ type: 'SPLIT', date: '2025-03-01', splitRatio: '2' })
			).ok
		).toBe(true);
		expect(
			createTransactionFromForm(
				conn.db,
				acao.data.id,
				makeFormData({ type: 'JCP', date: '2025-04-01', grossAmount: '100', taxAmount: '15' })
			).ok
		).toBe(true);

		// Invalid transaction type for FII (COUPON) must be rejected
		expect(
			createTransactionFromForm(
				conn.db,
				fii.data.id,
				makeFormData({ type: 'COUPON', date: '2025-03-01', grossAmount: '50' })
			).ok
		).toBe(false);

		// Detail checks
		const fiiDetail = getAssetDetail(conn.db, fii.data.id, '2025-06-01');
		expect(fiiDetail?.kind).toBe('VARIABLE');
		if (fiiDetail?.kind === 'VARIABLE') {
			expect(fiiDetail.asset.ticker).toBe('HGLG11');
			expect(fiiDetail.position!.currentGrossValue.eq('16000')).toBe(true);
			expect(fiiDetail.position!.estimatedIr.eq('200')).toBe(true); // 20% of 1000
		}

		const fundoDetail = getAssetDetail(conn.db, fundo.data.id, '2025-06-01');
		expect(fundoDetail?.kind).toBe('FUNDO');
		if (fundoDetail?.kind === 'FUNDO') {
			expect(fundoDetail.position!.ledger.openQuantity.eq('980')).toBe(true);
			expect(fundoDetail.position!.totalTaxAlreadyPaid.eq('220')).toBe(true);
		}

		const acaoDetail = getAssetDetail(conn.db, acao.data.id, '2025-06-01');
		expect(acaoDetail?.kind).toBe('VARIABLE');
		if (acaoDetail?.kind === 'VARIABLE') {
			expect(acaoDetail.position!.ledger.openQuantity.eq('200')).toBe(true); // 100 * 2 split
			expect(acaoDetail.position!.ledger.totalJcpNet.eq('85')).toBe(true);
		}

		// Update asset preserves class and transactions
		expect(
			updateAssetFromForm(
				conn.db,
				etf.data.id,
				makeFormData({ name: 'IVVB11 S&P 500', ticker: 'ivvb11', taxRegime: 'EQUITY' })
			).ok
		).toBe(true);

		const all = listAllAssets(conn.db, '2025-06-01');
		expect(all).toHaveLength(4);
		const fiiItem = all.find((item) => item.assetClass === 'FII');
		const etfItem = all.find((item) => item.assetClass === 'ETF');
		expect(fiiItem?.marketValue?.eq('16000')).toBe(true);
		expect(fiiItem?.totalReturn?.eq('1110')).toBe(true);
		expect(fiiItem?.totalReturnPercent).not.toBeNull();
		expect(fiiItem?.netTotalReturnPercent).not.toBeNull();
		expect(fiiItem?.netTotalReturnPercent?.lt(fiiItem.totalReturnPercent!)).toBe(true);
		expect(etfItem?.marketValue).toBeNull();
		expect(etfItem?.remainingCostBasis?.eq('15000')).toBe(true);

		for (const item of all) {
			expect(item.holdingDays).toBeGreaterThan(0);
			expect(item.buyDate).not.toBeNull();
		}
		const totalShare = sum(all.map((item) => item.portfolioShare ?? ZERO));
		expect(totalShare.toDecimalPlaces(8).eq(1)).toBe(true);

		const dashboard = getPortfolioDashboard(conn.db, '2025-06-01');
		expect(dashboard.evaluationErrors).toEqual([]);
		expect(dashboard.openPositionCount).toBe(4);
		expect(dashboard.byAssetClass).toHaveLength(4);
		expect(dashboard.safety.protectedAssetCount).toBe(0);
		expect(dashboard.safety.unprotectedAssetCount).toBe(4);
	});
});
