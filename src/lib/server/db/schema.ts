import type Decimal from 'decimal.js';
import { sql } from 'drizzle-orm';
import {
	blob,
	customType,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { AI_PROPOSAL_STATUSES } from '#lib/ai/messages';
import {
	BILL_CYCLE_STATUSES,
	BILL_ENTRY_KINDS,
	BILL_ENTRY_STATUSES,
	BILL_SPLIT_SCOPES,
	PAYMENT_METHOD_KINDS,
	RECURRING_AMOUNT_MODES
} from '#lib/bills/types';
import type { YearMonth } from '#lib/bills/year-month';
import { d } from '#lib/utils/decimal';
import {
	ASSET_CLASSES,
	INDEX_NAMES,
	INDEXERS,
	type MarketBenchmarkId,
	RF_TYPES,
	TAX_REGIMES,
	TRANSACTION_TYPES
} from '#lib/finance/interfaces';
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

export const ONLINE_VALUATION_SOURCES = ['YAHOO'] as const;

export const INDEX_PERIOD_TYPES = ['DAILY', 'MONTHLY'] as const;
export type IndexPeriodType = (typeof INDEX_PERIOD_TYPES)[number];

export const INDEX_SOURCES = ['BCB_SGS', 'MANUAL'] as const;
export type IndexSource = (typeof INDEX_SOURCES)[number];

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

export const manualValuations = sqliteTable(
	'manual_valuations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		assetId: integer('asset_id')
			.notNull()
			.references(() => assets.id, { onDelete: 'cascade' }),
		date: text('date').notNull().$type<IsoDate>(),
		unitPrice: decimalText('unit_price').notNull(),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('manual_valuations_asset_date_idx').on(table.assetId, table.date)]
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

export const cachedOnlineValuations = sqliteTable(
	'cached_online_valuations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		symbol: text('symbol').notNull(),
		date: text('date').notNull().$type<IsoDate>(),
		closePrice: decimalText('close_price').notNull(),
		adjClosePrice: decimalText('adj_close_price').notNull(),
		source: text('source', { enum: ONLINE_VALUATION_SOURCES }).notNull().default('YAHOO'),
		fetchedAt: text('fetched_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('cached_online_valuations_symbol_date_uidx').on(table.symbol, table.date)]
);

export const marketBenchmarks = sqliteTable(
	'market_benchmarks',
	{
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		symbol: text('symbol').notNull().$type<MarketBenchmarkId>()
	},
	(table) => [primaryKey({ columns: [table.userId, table.symbol] })]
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

export const preferences = sqliteTable('preferences', {
	userId: integer('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	geminiApiKey: text('gemini_api_key'),
	geminiModel: text('gemini_model'),
	updatedAt: text('updated_at')
		.notNull()
		.default(sql`CURRENT_TIMESTAMP`)
});

const AI_MESSAGE_ROLES = ['USER', 'ASSISTANT'] as const;
export type AiMessageRole = (typeof AI_MESSAGE_ROLES)[number];

export const aiConversations = sqliteTable(
	'ai_conversations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		providerSessionId: text('provider_session_id'),
		providerSessionModel: text('provider_session_model'),
		pendingToolCallsJson: text('pending_tool_calls_json'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('ai_conversations_user_updated_idx').on(table.userId, table.updatedAt)]
);

export const aiMessages = sqliteTable(
	'ai_messages',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		conversationId: integer('conversation_id')
			.notNull()
			.references(() => aiConversations.id, { onDelete: 'cascade' }),
		role: text('role', { enum: AI_MESSAGE_ROLES }).notNull(),
		content: text('content').notNull(),
		attachmentsJson: text('attachments_json'),
		proposalJson: text('proposal_json'),
		proposalStatus: text('proposal_status', { enum: AI_PROPOSAL_STATUSES }),
		proposalResultJson: text('proposal_result_json'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('ai_messages_conversation_idx').on(table.conversationId, table.id)]
);

export const billMembers = sqliteTable(
	'bill_members',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		defaultIncome: decimalText('default_income'),
		incomeCapPercent: decimalText('income_cap_percent'),
		defaultWeight: decimalText('default_weight')
			.notNull()
			.default(sql`'1'`),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('bill_members_user_name_uidx').on(table.userId, table.name)]
);

export const billPaymentMethods = sqliteTable(
	'bill_payment_methods',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		kind: text('kind', { enum: PAYMENT_METHOD_KINDS }).notNull(),
		ownerMemberId: integer('owner_member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		closingDay: integer('closing_day'),
		dueDay: integer('due_day'),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [
		uniqueIndex('bill_payment_methods_user_name_uidx').on(table.userId, table.name),
		index('bill_payment_methods_user_owner_idx').on(table.userId, table.ownerMemberId)
	]
);

export const billRecurringTemplates = sqliteTable(
	'bill_recurring_templates',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		dueDay: integer('due_day').notNull(),
		amountMode: text('amount_mode', { enum: RECURRING_AMOUNT_MODES }).notNull(),
		defaultAmount: decimalText('default_amount'),
		paymentMethodId: integer('payment_method_id').references(() => billPaymentMethods.id, {
			onDelete: 'set null'
		}),
		paidByMemberId: integer('paid_by_member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('bill_recurring_templates_user_name_uidx').on(table.userId, table.name)]
);

export const billRecurringTemplateParticipants = sqliteTable(
	'bill_recurring_template_participants',
	{
		templateId: integer('template_id')
			.notNull()
			.references(() => billRecurringTemplates.id, { onDelete: 'cascade' }),
		memberId: integer('member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		weight: decimalText('weight')
			.notNull()
			.default(sql`'1'`)
	},
	(table) => [primaryKey({ columns: [table.templateId, table.memberId] })]
);

export const billCycles = sqliteTable(
	'bill_cycles',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		referenceMonth: text('reference_month').notNull().$type<YearMonth>(),
		status: text('status', { enum: BILL_CYCLE_STATUSES }).notNull().default('OPEN'),
		closedDate: text('closed_date').$type<IsoDate>(),
		closedAt: text('closed_at'),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [uniqueIndex('bill_cycles_user_month_uidx').on(table.userId, table.referenceMonth)]
);

export const billCycleMembers = sqliteTable(
	'bill_cycle_members',
	{
		cycleId: integer('cycle_id')
			.notNull()
			.references(() => billCycles.id, { onDelete: 'cascade' }),
		memberId: integer('member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		income: decimalText('income'),
		incomeCapPercent: decimalText('income_cap_percent'),
		participates: integer('participates', { mode: 'boolean' }).notNull().default(true)
	},
	(table) => [primaryKey({ columns: [table.cycleId, table.memberId] })]
);

export const billInstallmentPlans = sqliteTable(
	'bill_installment_plans',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		description: text('description').notNull(),
		totalAmount: decimalText('total_amount').notNull(),
		installmentCount: integer('installment_count').notNull(),
		purchaseDate: text('purchase_date').notNull().$type<IsoDate>(),
		firstReferenceMonth: text('first_reference_month').notNull().$type<YearMonth>(),
		paymentMethodId: integer('payment_method_id').references(() => billPaymentMethods.id, {
			onDelete: 'set null'
		}),
		paidByMemberId: integer('paid_by_member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		splitScope: text('split_scope', { enum: BILL_SPLIT_SCOPES }).notNull().default('SHARED'),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [
		index('bill_installment_plans_user_month_idx').on(table.userId, table.firstReferenceMonth)
	]
);

export const billInstallmentPlanParticipants = sqliteTable(
	'bill_installment_plan_participants',
	{
		planId: integer('plan_id')
			.notNull()
			.references(() => billInstallmentPlans.id, { onDelete: 'cascade' }),
		memberId: integer('member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		weight: decimalText('weight')
			.notNull()
			.default(sql`'1'`)
	},
	(table) => [primaryKey({ columns: [table.planId, table.memberId] })]
);

export const billEntries = sqliteTable(
	'bill_entries',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		referenceMonth: text('reference_month').notNull().$type<YearMonth>(),
		kind: text('kind', { enum: BILL_ENTRY_KINDS }).notNull(),
		splitScope: text('split_scope', { enum: BILL_SPLIT_SCOPES }).notNull().default('SHARED'),
		status: text('status', { enum: BILL_ENTRY_STATUSES }).notNull().default('CONFIRMED'),
		description: text('description').notNull(),
		date: text('date').notNull().$type<IsoDate>(),
		amount: decimalText('amount').notNull(),
		paymentMethodId: integer('payment_method_id').references(() => billPaymentMethods.id, {
			onDelete: 'set null'
		}),
		paidByMemberId: integer('paid_by_member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		installmentPlanId: integer('installment_plan_id').references(() => billInstallmentPlans.id, {
			onDelete: 'set null'
		}),
		installmentNumber: integer('installment_number'),
		installmentTotal: integer('installment_total'),
		recurringTemplateId: integer('recurring_template_id').references(
			() => billRecurringTemplates.id,
			{ onDelete: 'set null' }
		),
		notes: text('notes'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`CURRENT_TIMESTAMP`)
	},
	(table) => [index('bill_entries_user_month_idx').on(table.userId, table.referenceMonth)]
);

export const billEntryParticipants = sqliteTable(
	'bill_entry_participants',
	{
		entryId: integer('entry_id')
			.notNull()
			.references(() => billEntries.id, { onDelete: 'cascade' }),
		memberId: integer('member_id')
			.notNull()
			.references(() => billMembers.id, { onDelete: 'cascade' }),
		weight: decimalText('weight')
			.notNull()
			.default(sql`'1'`)
	},
	(table) => [primaryKey({ columns: [table.entryId, table.memberId] })]
);

export const billCycleReports = sqliteTable('bill_cycle_reports', {
	cycleId: integer('cycle_id')
		.primaryKey()
		.references(() => billCycles.id, { onDelete: 'cascade' }),
	reportVersion: integer('report_version').notNull(),
	reportHtml: blob('report_html', { mode: 'buffer' }).notNull(),
	entryCount: integer('entry_count').notNull(),
	totalSharedGross: decimalText('total_shared_gross').notNull(),
	totalPersonal: decimalText('total_personal').notNull(),
	cappedMemberNamesJson: text('capped_member_names_json').notNull(),
	createdAt: text('created_at')
		.notNull()
		.default(sql`CURRENT_TIMESTAMP`)
});
