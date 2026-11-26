import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, runMigrations, type DbConnection } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	indexRates,
	marketValuations,
	projectionAssumptions,
	transactions
} from '#lib/server/db/schema';

describe('sqlite schema & migrations', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('applies migrations and supports all core tables with foreign keys', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		const [broker] = conn.db
			.insert(brokers)
			.values({ name: 'BTG Pactual' })
			.returning()
			.all();
		expect(broker.id).toBeGreaterThan(0);

		const [cra] = conn.db
			.insert(assets)
			.values({
				name: 'CRA Exemplo 2030',
				ticker: 'CRA02300ABC',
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
				rate: '0.075',
				indexLagMonths: 1,
				anniversaryDay: 15,
				maturityDate: '2030-06-15'
			})
			.run();

		conn.db
			.insert(transactions)
			.values([
				{
					assetId: cra.id,
					brokerId: broker.id,
					type: 'BUY',
					date: '2024-01-10',
					quantity: '10',
					unitPrice: '1000.00',
					grossAmount: '10000.00'
				},
				{
					assetId: cra.id,
					brokerId: broker.id,
					type: 'AMORTIZATION',
					date: '2025-01-15',
					grossAmount: '2000.00'
				}
			])
			.run();

		conn.db
			.insert(marketValuations)
			.values({
				assetId: cra.id,
				date: '2025-02-01',
				unitPrice: '850.123456'
			})
			.run();

		conn.db
			.insert(indexRates)
			.values({
				indexName: 'IPCA',
				date: '2025-01-01',
				value: '0.0016',
				periodType: 'MONTHLY',
				source: 'BCB_SGS'
			})
			.run();

		conn.db
			.insert(projectionAssumptions)
			.values({
				indexName: 'IPCA',
				annualRate: '0.045'
			})
			.run();

		const assetTx = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, cra.id))
			.all();
		expect(assetTx).toHaveLength(2);

		// Deleting broker sets transaction.brokerId to null without deleting transactions
		conn.db.delete(brokers).where(eq(brokers.id, broker.id)).run();
		const afterBrokerDelete = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, cra.id))
			.all();
		expect(afterBrokerDelete).toHaveLength(2);
		expect(afterBrokerDelete[0].brokerId).toBeNull();

		// Deleting asset cascades to fixed_income_terms, transactions, and market_valuations
		conn.db.delete(assets).where(eq(assets.id, cra.id)).run();
		expect(conn.db.select().from(fixedIncomeTerms).all()).toHaveLength(0);
		expect(conn.db.select().from(transactions).all()).toHaveLength(0);
		expect(conn.db.select().from(marketValuations).all()).toHaveLength(0);
	});

	it('enforces unique (index_name, date) on index_rates', () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);

		conn.db
			.insert(indexRates)
			.values({
				indexName: 'CDI',
				date: '2025-01-02',
				value: '0.000455',
				periodType: 'DAILY',
				source: 'BCB_SGS'
			})
			.run();

		expect(() => {
			conn!.db
				.insert(indexRates)
				.values({
					indexName: 'CDI',
					date: '2025-01-02',
					value: '0.000460',
					periodType: 'DAILY',
					source: 'MANUAL'
				})
				.run();
		}).toThrow();
	});
});
