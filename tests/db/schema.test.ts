import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { d, ZERO } from '#lib/finance/decimal';
import { toMarketBenchmarkId } from '#lib/finance/benchmarks';
import { verifyPassword } from '#lib/server/auth/password';
import { createDb, type DbConnection, runMigrations } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	indexRates,
	manualValuations,
	marketBenchmarks,
	projectionAssumptions,
	sessions,
	transactions,
	uiState,
	users
} from '#lib/server/db/schema';
import { toIsoDate } from '#lib/utils/date.ts';

describe('sqlite schema & migrations', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('applies migrations and supports all core tables with foreign keys', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const [user] = conn.db
			.insert(users)
			.values({ username: 'tester', passwordHash: 'scrypt:00:00' })
			.returning()
			.all();

		const [broker] = conn.db
			.insert(brokers)
			.values({ userId: user.id, name: 'BTG Pactual' })
			.returning()
			.all();
		expect(broker.id).toBeGreaterThan(0);

		const [cra] = conn.db
			.insert(assets)
			.values({
				userId: user.id,
				name: 'CRA Exemplo 2030',
				ticker: 'CRA02300ABC',
				brokerId: broker.id,
				assetClass: 'RENDA_FIXA',
				rfType: 'CRA',
				taxRegime: 'EXEMPT',
				issuer: 'Securitizadora X'
			})
			.returning()
			.all();

		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: cra.id,
				indexer: 'IPCA_PLUS',
				rate: d('0.075'),
				indexLagMonths: 1,
				anniversaryDay: 15,
				maturityDate: toIsoDate('2030-06-15')
			})
			.run();

		conn.db
			.insert(transactions)
			.values([
				{
					assetId: cra.id,
					type: 'BUY',
					date: toIsoDate('2024-01-10'),
					quantity: d('10'),
					unitPrice: d('1000.00'),
					grossAmount: d('10000.00')
				},
				{
					assetId: cra.id,
					type: 'AMORTIZATION',
					date: toIsoDate('2025-01-15'),
					grossAmount: d('2000.00')
				}
			])
			.run();

		conn.db
			.insert(manualValuations)
			.values({
				assetId: cra.id,
				date: toIsoDate('2025-02-01'),
				unitPrice: d('850.123456')
			})
			.run();

		conn.db
			.insert(indexRates)
			.values({
				indexName: 'IPCA',
				date: toIsoDate('2025-01-01'),
				value: d('0.0016'),
				periodType: 'MONTHLY',
				source: 'BCB_SGS'
			})
			.run();

		conn.db
			.insert(projectionAssumptions)
			.values({
				userId: user.id,
				indexName: 'IPCA',
				annualRate: d('0.045')
			})
			.run();

		const assetTx = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, cra.id))
			.all();
		expect(assetTx).toHaveLength(2);
		expect(assetTx[0].grossAmount.eq(d('10000'))).toBe(true);
		expect(assetTx[0].taxAmount.eq(ZERO)).toBe(true);
		expect(assetTx[0].feeAmount.eq(ZERO)).toBe(true);

		// Deleting broker sets asset.brokerId to null without deleting the asset or its transactions
		conn.db.delete(brokers).where(eq(brokers.id, broker.id)).run();
		const afterBrokerDelete = conn.db.select().from(assets).where(eq(assets.id, cra.id)).get();
		expect(afterBrokerDelete).toBeDefined();
		expect(afterBrokerDelete!.brokerId).toBeNull();

		// Deleting asset cascades to fixed_income_terms, transactions, and market_valuations
		conn.db.delete(assets).where(eq(assets.id, cra.id)).run();
		expect(conn.db.select().from(fixedIncomeTerms).all()).toHaveLength(0);
		expect(conn.db.select().from(transactions).all()).toHaveLength(0);
		expect(conn.db.select().from(manualValuations).all()).toHaveLength(0);
	});

	it('enforces per-user broker name uniqueness and cascades user deletion', () => {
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

		const [aliceBroker] = conn.db
			.insert(brokers)
			.values({ userId: alice.id, name: 'BTG Pactual' })
			.returning()
			.all();
		conn.db.insert(brokers).values({ userId: bob.id, name: 'BTG Pactual' }).run();

		expect(() => {
			conn!.db.insert(brokers).values({ userId: alice.id, name: 'BTG Pactual' }).run();
		}).toThrow();

		const [aliceAsset] = conn.db
			.insert(assets)
			.values({
				userId: alice.id,
				name: 'CDB Alice',
				brokerId: aliceBroker.id,
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning()
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({ assetId: aliceAsset.id, indexer: 'PRE', rate: d('0.12') })
			.run();
		conn.db
			.insert(transactions)
			.values({
				assetId: aliceAsset.id,
				type: 'BUY',
				date: toIsoDate('2025-01-02'),
				grossAmount: d('1000')
			})
			.run();
		conn.db
			.insert(manualValuations)
			.values({ assetId: aliceAsset.id, date: toIsoDate('2025-02-01'), unitPrice: d('1010') })
			.run();
		conn.db
			.insert(projectionAssumptions)
			.values({ userId: alice.id, indexName: 'CDI', annualRate: d('0.11') })
			.run();
		conn.db
			.insert(uiState)
			.values({ userId: alice.id, key: 'assets.hiddenColumns', value: '[]' })
			.run();
		conn.db
			.insert(sessions)
			.values({ id: 'sess-alice', userId: alice.id, expiresAt: '2099-01-01T00:00:00.000Z' })
			.run();
		const imabId = toMarketBenchmarkId('IMAB11.SA');
		conn.db.insert(marketBenchmarks).values({ userId: alice.id, symbol: imabId }).run();
		conn.db.insert(marketBenchmarks).values({ userId: bob.id, symbol: imabId }).run();

		expect(() => {
			conn!.db.insert(marketBenchmarks).values({ userId: alice.id, symbol: imabId }).run();
		}).toThrow();

		conn.db.delete(users).where(eq(users.id, alice.id)).run();

		expect(conn.db.select().from(sessions).all()).toHaveLength(0);
		expect(conn.db.select().from(brokers).all()).toHaveLength(1);
		expect(conn.db.select().from(marketBenchmarks).all()).toHaveLength(1);
		expect(conn.db.select().from(assets).all()).toHaveLength(0);
		expect(conn.db.select().from(fixedIncomeTerms).all()).toHaveLength(0);
		expect(conn.db.select().from(transactions).all()).toHaveLength(0);
		expect(conn.db.select().from(manualValuations).all()).toHaveLength(0);
		expect(conn.db.select().from(projectionAssumptions).all()).toHaveLength(0);
		expect(conn.db.select().from(uiState).all()).toHaveLength(0);
	});

	it('migrates legacy data under admin user while passing foreign_key_check', () => {
		conn = createDb(':memory:');
		const drizzleDir = path.resolve('drizzle');
		const legacyFiles = [
			'0000_hesitant_supernaut.sql',
			'0001_collapse_tesouro_rf_type.sql',
			'0002_move_broker_id_to_assets.sql',
			'0003_add_benchmark_prices.sql',
			'0004_add_ui_state.sql'
		];

		for (const file of legacyFiles) {
			const sqlText = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
			for (const stmt of sqlText.split('--> statement-breakpoint')) {
				const trimmed = stmt.trim();
				if (trimmed) conn.sqlite.exec(trimmed);
			}
		}

		// Seed legacy single-user rows
		conn.sqlite.exec(`
			INSERT INTO brokers (id, name) VALUES (1, 'XP');
			INSERT INTO assets (id, name, broker_id, asset_class, rf_type, tax_regime)
			VALUES (10, 'Tesouro Selic 2029', 1, 'RENDA_FIXA', 'TESOURO', 'REGRESSIVE_RF');
			INSERT INTO fixed_income_terms (asset_id, indexer, rate) VALUES (10, 'SELIC_PLUS', '0.001');
			INSERT INTO transactions (asset_id, type, date, quantity, gross_amount)
			VALUES (10, 'BUY', '2025-01-02', '1', '15000');
			INSERT INTO projection_assumptions (index_name, annual_rate) VALUES ('CDI', '0.12');
			INSERT INTO ui_state (key, value) VALUES ('assets.hiddenColumns', '["brokerName"]');
		`);

		// Apply tenant and Yahoo asset-sync migrations with foreign_keys disabled outside the transaction
		conn.sqlite.pragma('foreign_keys = OFF');
		conn.sqlite.exec('BEGIN');
		for (const file of [
			'0005_add_multiuser_auth.sql',
			'0006_add_yahoo_asset_sync.sql',
			'0007_unique_yahoo_asset_valuations.sql',
			'0008_rename_online_sync_column.sql',
			'0009_unify_online_valuations.sql',
			'0010_add_custom_benchmarks.sql',
			'0011_unify_market_benchmarks.sql',
			'0012_drop_market_benchmark_label.sql'
		]) {
			const migration = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
			for (const stmt of migration.split('--> statement-breakpoint')) {
				const trimmed = stmt.trim();
				if (trimmed) conn.sqlite.exec(trimmed);
			}
		}
		conn.sqlite.exec('COMMIT');
		conn.sqlite.pragma('foreign_keys = ON');

		expect(conn.sqlite.pragma('foreign_key_check')).toEqual([]);

		const adminRow = conn.db.select().from(users).where(eq(users.username, 'admin')).get();
		expect(adminRow).toBeDefined();
		expect(adminRow!.id).toBe(1);
		expect(verifyPassword('admin', adminRow!.passwordHash)).toBe(true);
		expect(conn.db.select().from(brokers).all()).toHaveLength(1);
		expect(conn.db.select().from(assets).all()).toHaveLength(1);
		expect(conn.db.select().from(transactions).all()).toHaveLength(1);
		expect(conn.db.select().from(projectionAssumptions).all()).toHaveLength(1);
		expect(
			conn.db
				.select()
				.from(marketBenchmarks)
				.all()
				.map((r) => r.symbol)
				.sort()
		).toEqual(['IVVB11.SA', 'XFIX11.SA', '^BVSP']);
		expect(conn.db.select().from(uiState).all()).toHaveLength(2);
	});

	it('enforces unique (index_name, date) on index_rates', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		conn.db
			.insert(indexRates)
			.values({
				indexName: 'CDI',
				date: toIsoDate('2025-01-02'),
				value: d('0.000455'),
				periodType: 'DAILY',
				source: 'BCB_SGS'
			})
			.run();

		expect(() => {
			conn!.db
				.insert(indexRates)
				.values({
					indexName: 'CDI',
					date: toIsoDate('2025-01-02'),
					value: d('0.000460'),
					periodType: 'DAILY',
					source: 'MANUAL'
				})
				.run();
		}).toThrow();
	});
});
