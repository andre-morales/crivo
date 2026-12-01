import type Decimal from 'decimal.js';
import { sql } from 'drizzle-orm';
import {
	customType,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { d } from '#lib/finance/decimal';
import type { IsoDate } from '#lib/utils/date';

const decimalText = customType<{ data: Decimal; driverData: string }>({
	dataType() {
		return 'text';
	},
	toDriver(value: Decimal): string {
		return value.toFixed();
	},
	fromDriver(value: string): Decimal {
		return d(value);
	}
});

export const ASSET_CLASSES = ['RENDA_FIXA', 'FII', 'ACAO', 'ETF', 'FUNDO'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const RF_TYPES = [
	'CDB',
	'LCI',
	'LCA',
	'CRI',
	'CRA',
	'TESOURO',
	'DEBENTURE',
	'DEBENTURE_INCENTIVADA'
] as const;
export type RfType = (typeof RF_TYPES)[number];

export const TAX_REGIMES = [
	'EXEMPT',
	'REGRESSIVE_RF',
	'EQUITY',
	'FII',
	'FUND_LONG',
	'FUND_SHORT'
] as const;
export type TaxRegime = (typeof TAX_REGIMES)[number];

export const INDEXERS = ['PRE', 'CDI_PCT', 'CDI_PLUS', 'IPCA_PLUS', 'SELIC_PLUS'] as const;
export type Indexer = (typeof INDEXERS)[number];

export const TRANSACTION_TYPES = [
	'BUY',
	'SELL',
	'AMORTIZATION',
	'COUPON',
	'DIVIDEND',
	'JCP',
	'MATURITY',
	'SPLIT',
	'COME_COTAS'
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const VALUATION_SOURCES = ['MANUAL', 'YAHOO'] as const;
export type ValuationSource = (typeof VALUATION_SOURCES)[number];

export const INDEX_NAMES = ['CDI', 'SELIC', 'IPCA'] as const;
export type IndexName = (typeof INDEX_NAMES)[number];

export const INDEX_PERIOD_TYPES = ['DAILY', 'MONTHLY'] as const;
export type IndexPeriodType = (typeof INDEX_PERIOD_TYPES)[number];

export const INDEX_SOURCES = ['BCB_SGS', 'MANUAL'] as const;
export type IndexSource = (typeof INDEX_SOURCES)[number];

export const MARKET_BENCHMARK_IDS = ['IBOV', 'IFIX', 'IVVB11'] as const;
export type MarketBenchmarkId = (typeof MARKET_BENCHMARK_IDS)[number];

export const MARKET_BENCHMARK_SOURCES = ['YAHOO', 'MANUAL'] as const;
export type MarketBenchmarkSource = (typeof MARKET_BENCHMARK_SOURCES)[number];

export const users = sqliteTable('users', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	username: text('username').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	createdAt: text('created_at')
		.notNull()
		.default(sql`CURRENT_TIMESTAMP`)
});

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: text('expires_at').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('sessions_user_id_idx').on(table.userId)]
);

export const brokers = sqliteTable(
	'brokers',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('brokers_user_name_uidx').on(table.userId, table.name)]
);

export const assets = sqliteTable(
	'assets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		ticker: text('ticker'),
		onlineSyncEnabled: integer('online_sync_enabled', { mode: 'boolean' }).notNull().default(false),
		brokerId: integer('broker_id').references(() => brokers.id, { onDelete: 'set null' }),
		assetClass: text('asset_class', { enum: ASSET_CLASSES }).notNull(),
		rfType: text('rf_type', { enum: RF_TYPES }),
		taxRegime: text('tax_regime', { enum: TAX_REGIMES }).notNull(),
		issuer: text('issuer'),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('assets_user_id_idx').on(table.userId)]
);

export const fixedIncomeTerms = sqliteTable('fixed_income_terms', {
	assetId: integer('asset_id')
		.primaryKey()
		.references(() => assets.id, { onDelete: 'cascade' }),
	indexer: text('indexer', { enum: INDEXERS }).notNull(),
	rate: decimalText('rate').notNull(),
	indexLagMonths: integer('index_lag_months').notNull().default(0),
	anniversaryDay: integer('anniversary_day'),
	issueDate: text('issue_date').$type<IsoDate>(),
	maturityDate: text('maturity_date').$type<IsoDate>()
});

export const transactions = sqliteTable(
	'transactions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		assetId: integer('asset_id')
			.notNull()
			.references(() => assets.id, { onDelete: 'cascade' }),
		type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
		date: text('date').notNull().$type<IsoDate>(),
		quantity: decimalText('quantity'),
		unitPrice: decimalText('unit_price'),
		grossAmount: decimalText('gross_amount').notNull(),
		taxAmount: decimalText('tax_amount')
			.notNull()
			.default(sql`'0'`),
		feeAmount: decimalText('fee_amount')
			.notNull()
			.default(sql`'0'`),
		contractedRate: decimalText('contracted_rate'),
		splitRatio: decimalText('split_ratio'),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('transactions_asset_date_idx').on(table.assetId, table.date)]
);

export const marketValuations = sqliteTable(
	'market_valuations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		assetId: integer('asset_id')
			.notNull()
			.references(() => assets.id, { onDelete: 'cascade' }),
		date: text('date').notNull().$type<IsoDate>(),
		unitPrice: decimalText('unit_price').notNull(),
		source: text('source', { enum: VALUATION_SOURCES }).notNull().default('MANUAL'),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [
		index('market_valuations_asset_date_idx').on(table.assetId, table.date),
		uniqueIndex('market_valuations_yahoo_asset_date_uidx')
			.on(table.assetId, table.date)
			.where(sql`${table.source} = 'YAHOO'`)
	]
);

export const indexRates = sqliteTable(
	'index_rates',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		indexName: text('index_name', { enum: INDEX_NAMES }).notNull(),
		date: text('date').notNull().$type<IsoDate>(),
		value: decimalText('value').notNull(),
		periodType: text('period_type', { enum: INDEX_PERIOD_TYPES }).notNull(),
		source: text('source', { enum: INDEX_SOURCES }).notNull().default('BCB_SGS'),
		fetchedAt: text('fetched_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('index_rates_name_date_uidx').on(table.indexName, table.date)]
);

export const projectionAssumptions = sqliteTable(
	'projection_assumptions',
	{
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		indexName: text('index_name', { enum: INDEX_NAMES }).notNull(),
		annualRate: decimalText('annual_rate').notNull(),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [primaryKey({ columns: [table.userId, table.indexName] })]
);

export const benchmarkPrices = sqliteTable(
	'benchmark_prices',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		benchmarkId: text('benchmark_id', { enum: MARKET_BENCHMARK_IDS }).notNull(),
		date: text('date').notNull().$type<IsoDate>(),
		closePrice: decimalText('close_price').notNull(),
		source: text('source', { enum: MARKET_BENCHMARK_SOURCES }).notNull().default('YAHOO'),
		fetchedAt: text('fetched_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('benchmark_prices_id_date_uidx').on(table.benchmarkId, table.date)]
);

export const uiState = sqliteTable(
	'ui_state',
	{
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		value: text('value').notNull()
	},
	(table) => [primaryKey({ columns: [table.userId, table.key] })]
);
