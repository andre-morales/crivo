import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { confirmFixedIncomeImportSchema } from '#lib/ai/fixed-income-import-schema';
import {
	assertPendingProposalMessage,
	persistChatExchange,
	updateMessageProposalStatus
} from '#lib/server/ai/conversations';
import type { CrivoDb, DbConnection, UserDb } from '#lib/server/db';
import {
	assets,
	brokers,
	fixedIncomeTerms,
	manualValuations,
	transactions
} from '#lib/server/db/schema';
import {
	applyFixedIncomeImport,
	loadFixedIncomeMatchContext
} from '#lib/server/portfolio/import-fixed-income';
import { toIsoDate } from '#lib/utils/date';
import { d } from '#lib/utils/decimal';
import { createTestUserDb, openTestDb } from '../helpers/db';

describe('applyFixedIncomeImport (atomic & idempotent)', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('creates new Renda Fixa assets with BUY lot and market valuation, and skips unchecked rows', () => {
		conn = openTestDb();
		const ctx = createTestUserDb(conn, 'alice');

		const [broker] = conn.db
			.insert(brokers)
			.values({ userId: ctx.userId, name: 'BTG Pactual' })
			.returning({ id: brokers.id })
			.all();

		const input = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: null,
					statementDate: '2026-12-09',
					brokerId: broker.id,
					name: 'LCA Banco ABC 95% CDI',
					rfType: 'LCA',
					ticker: 'LCA26001',
					issuer: 'Banco ABC',
					indexer: 'CDI_PCT',
					ratePercent: 95,
					buyDate: '2025-06-01',
					maturityDate: '2027-06-01',
					investedAmount: 20000,
					marketValue: 21500.4,
					quantity: null
				},
				{
					included: false,
					targetAssetId: null,
					statementDate: '2026-12-08',
					brokerId: null,
					name: 'CDB Ignorado',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'PRE',
					ratePercent: 13,
					buyDate: '2025-06-01',
					maturityDate: null,
					investedAmount: 1000,
					marketValue: null,
					quantity: null
				}
			]
		});

		const summary = applyFixedIncomeImport(ctx, input);
		expect(summary).toEqual({
			created: 1,
			updated: 0,
			skipped: 1,
			warnings: [],
			valuationDates: ['2026-12-09']
		});

		const createdAssets = conn.db.select().from(assets).all();
		expect(createdAssets).toHaveLength(1);
		expect(createdAssets[0].name).toBe('LCA Banco ABC 95% CDI');
		expect(createdAssets[0].taxRegime).toBe('EXEMPT');
		expect(createdAssets[0].brokerId).toBe(broker.id);

		const terms = conn.db.select().from(fixedIncomeTerms).all();
		expect(terms).toHaveLength(1);
		expect(terms[0].rate.eq(d('0.95'))).toBe(true);
		expect(terms[0].maturityDate).toBe('2027-06-01');

		const txs = conn.db.select().from(transactions).all();
		expect(txs).toHaveLength(1);
		expect(txs[0].type).toBe('BUY');
		expect(txs[0].quantity?.eq(d('1'))).toBe(true);
		expect(txs[0].grossAmount.eq(d('20000'))).toBe(true);

		const vals = conn.db.select().from(manualValuations).all();
		expect(vals).toHaveLength(1);
		expect(vals[0].date).toBe('2026-12-09');
		expect(vals[0].unitPrice.eq(d('21500.4'))).toBe(true);
	});

	it('updates matched assets non-destructively, divides marketValue by openQuantity, and upserts same-date valuations idempotently', () => {
		conn = openTestDb();
		const ctx = createTestUserDb(conn, 'alice');

		const [broker] = conn.db
			.insert(brokers)
			.values({ userId: ctx.userId, name: 'XP' })
			.returning({ id: brokers.id })
			.all();

		const [existing] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CRI Direcional',
				ticker: null,
				brokerId: null,
				assetClass: 'RENDA_FIXA',
				rfType: 'CRI',
				taxRegime: 'EXEMPT',
				issuer: 'Emissor Original'
			})
			.returning({ id: assets.id })
			.all();

		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: existing.id,
				indexer: 'IPCA_PLUS',
				rate: d('0.075'),
				maturityDate: null
			})
			.run();

		conn.db
			.insert(transactions)
			.values({
				assetId: existing.id,
				type: 'BUY',
				date: toIsoDate('2025-01-10'),
				quantity: d('10'),
				unitPrice: d('1000'),
				grossAmount: d('10000')
			})
			.run();

		const buildPayload = (marketValue: number) =>
			confirmFixedIncomeImportSchema.parse({
				rows: [
					{
						included: true,
						targetAssetId: existing.id,
						statementDate: '2026-12-09',
						brokerId: broker.id,
						name: 'CRI Direcional PDF',
						rfType: 'CRI',
						ticker: 'CRI025999',
						issuer: 'Outro Emissor',
						indexer: 'IPCA_PLUS',
						ratePercent: 8,
						buyDate: '2025-01-10',
						maturityDate: '2030-05-15',
						investedAmount: 10000,
						marketValue,
						quantity: null
					}
				]
			});

		// First import
		const first = applyFixedIncomeImport(ctx, buildPayload(11250));
		expect(first.updated).toBe(1);
		expect(first.warnings).toEqual([]);

		// Updatable metadata (name, issuer) applied; blank metadata (ticker, brokerId, maturityDate)
		// filled; populated positive rate preserved
		const updatedAsset = conn.db.select().from(assets).where(eq(assets.id, existing.id)).get()!;
		expect(updatedAsset.name).toBe('CRI Direcional PDF');
		expect(updatedAsset.issuer).toBe('Outro Emissor');
		expect(updatedAsset.ticker).toBe('CRI025999');
		expect(updatedAsset.brokerId).toBe(broker.id);

		const updatedTerms = conn.db
			.select()
			.from(fixedIncomeTerms)
			.where(eq(fixedIncomeTerms.assetId, existing.id))
			.get()!;
		expect(updatedTerms.rate.eq(d('0.075'))).toBe(true);
		expect(updatedTerms.maturityDate).toBe('2030-05-15');

		// BUY transaction was NOT duplicated
		expect(
			conn.db.select().from(transactions).where(eq(transactions.assetId, existing.id)).all()
		).toHaveLength(1);

		// unitPrice = 11250 / 10 = 1125
		const valsAfterFirst = conn.db
			.select()
			.from(manualValuations)
			.where(eq(manualValuations.assetId, existing.id))
			.all();
		expect(valsAfterFirst).toHaveLength(1);
		expect(valsAfterFirst[0].unitPrice.eq(d('1125'))).toBe(true);

		// Re-importing on the same statementDate updates in place (idempotent)
		applyFixedIncomeImport(ctx, buildPayload(11400));
		const valsAfterSecond = conn.db
			.select()
			.from(manualValuations)
			.where(eq(manualValuations.assetId, existing.id))
			.all();
		expect(valsAfterSecond).toHaveLength(1);
		expect(valsAfterSecond[0].unitPrice.eq(d('1140'))).toBe(true);
	});

	it('handles zero-tx matched assets by inserting initial BUY and warns on closed positions', () => {
		conn = openTestDb();
		const ctx = createTestUserDb(conn, 'alice');

		const [emptyAsset] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CDB Sem Lançamentos',
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({ assetId: emptyAsset.id, indexer: 'CDI_PCT', rate: d('1.1') })
			.run();

		const [closedAsset] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CDB Encerrado',
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({ assetId: closedAsset.id, indexer: 'CDI_PCT', rate: d('1.1') })
			.run();
		conn.db
			.insert(transactions)
			.values([
				{
					assetId: closedAsset.id,
					type: 'BUY',
					date: toIsoDate('2025-01-01'),
					quantity: d('1'),
					unitPrice: d('1000'),
					grossAmount: d('1000')
				},
				{
					assetId: closedAsset.id,
					type: 'SELL',
					date: toIsoDate('2026-01-01'),
					quantity: d('1'),
					unitPrice: d('1100'),
					grossAmount: d('1100')
				}
			])
			.run();

		const input = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: emptyAsset.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'CDB Sem Lançamentos',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'CDI_PCT',
					ratePercent: 110,
					buyDate: '2025-03-01',
					maturityDate: null,
					investedAmount: 5000,
					marketValue: 5300,
					quantity: null
				},
				{
					included: true,
					targetAssetId: closedAsset.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'CDB Encerrado',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'CDI_PCT',
					ratePercent: 110,
					buyDate: '2025-01-01',
					maturityDate: null,
					investedAmount: 1000,
					marketValue: 1200,
					quantity: null
				}
			]
		});

		const summary = applyFixedIncomeImport(ctx, input);
		expect(summary.updated).toBe(1);
		expect(summary.skipped).toBe(1);
		expect(summary.warnings).toHaveLength(1);
		expect(summary.warnings[0]).toContain('CDB Encerrado');

		expect(
			conn.db.select().from(transactions).where(eq(transactions.assetId, emptyAsset.id)).all()
		).toHaveLength(1);
		expect(
			conn.db
				.select()
				.from(manualValuations)
				.where(eq(manualValuations.assetId, emptyAsset.id))
				.all()
		).toHaveLength(1);
		expect(
			conn.db
				.select()
				.from(manualValuations)
				.where(eq(manualValuations.assetId, closedAsset.id))
				.all()
		).toHaveLength(0);
	});

	it('rolls back atomically on cross-tenant targetAssetId and supports atomic chat confirmation with savepoints', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');
		const bob = createTestUserDb(conn, 'bob');

		const [bobAsset] = conn.db
			.insert(assets)
			.values({
				userId: bob.userId,
				name: 'CDB Bob',
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.all();

		const badBatch = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: null,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'CDB Alice Novo',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'PRE',
					ratePercent: 12,
					buyDate: '2025-01-01',
					maturityDate: null,
					investedAmount: 1000,
					marketValue: 1050,
					quantity: null
				},
				{
					included: true,
					targetAssetId: bobAsset.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'Invasão',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'PRE',
					ratePercent: 12,
					buyDate: '2025-01-01',
					maturityDate: null,
					investedAmount: 1000,
					marketValue: 1050,
					quantity: null
				}
			]
		});

		expect(() => applyFixedIncomeImport(alice, badBatch)).toThrow(/não encontrado/);
		// Alice's first row was rolled back too
		expect(conn.db.select().from(assets).where(eq(assets.userId, alice.userId)).all()).toHaveLength(
			0
		);

		// Atomic savepoint confirmation with linked chat proposal message
		const exchange = persistChatExchange(alice, {
			conversationId: null,
			userContent: 'Importar',
			assistantContent: 'Pronto',
			assistantProposal: {
				kind: 'fixed_income_import',
				data: {
					skippedNonRfCount: 0,
					rows: []
				}
			}
		});

		const validBatch = confirmFixedIncomeImportSchema.parse({
			rows: [badBatch.rows[0]]
		});

		const confirmed = conn.db.transaction((tx) => {
			const txCtx: UserDb = { db: tx as unknown as CrivoDb, userId: alice.userId };
			assertPendingProposalMessage(txCtx, exchange.assistantMessage.id, 'fixed_income_import');
			const summary = applyFixedIncomeImport(txCtx, validBatch);
			const message = updateMessageProposalStatus(
				txCtx,
				exchange.assistantMessage.id,
				'CONFIRMED',
				{ kind: 'fixed_income_import', data: summary },
				'fixed_income_import'
			);
			return { summary, message };
		});

		expect(confirmed.summary.created).toBe(1);
		expect(confirmed.message.proposalStatus).toBe('CONFIRMED');
		expect(() => {
			assertPendingProposalMessage(alice, exchange.assistantMessage.id);
		}).toThrow(/já foi processada/);
	});
});

describe('applyFixedIncomeImport (write matrix, lot locks & safety checks)', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('updates clean single BUY lots, locks multi-lot or partially-sold assets, and protects blank-fill rules', () => {
		conn = openTestDb();
		const ctx = createTestUserDb(conn, 'alice');

		// 1. Clean single-lot asset with zero rate on CDI_PCT (fillable) + null rfType (fillable)
		const [singleLot] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CDB Limpo',
				ticker: 'ORIG01',
				assetClass: 'RENDA_FIXA',
				rfType: null,
				taxRegime: 'REGRESSIVE_RF',
				issuer: 'Banco A'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: singleLot.id,
				indexer: 'CDI_PCT',
				rate: d('0'),
				maturityDate: toIsoDate('2028-01-01')
			})
			.run();
		conn.db
			.insert(transactions)
			.values({
				assetId: singleLot.id,
				type: 'BUY',
				date: toIsoDate('2025-02-01'),
				quantity: d('5'),
				unitPrice: d('1000'),
				grossAmount: d('5000')
			})
			.run();

		// 2. Multi-lot asset (2 BUY lots -> locked) + valid SELIC_PLUS 0% (must NOT be overwritten)
		const [multiLot] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'Tesouro Selic 2029',
				assetClass: 'RENDA_FIXA',
				rfType: 'TESOURO',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: multiLot.id,
				indexer: 'SELIC_PLUS',
				rate: d('0'),
				maturityDate: toIsoDate('2029-03-01')
			})
			.run();
		conn.db
			.insert(transactions)
			.values([
				{
					assetId: multiLot.id,
					type: 'BUY',
					date: toIsoDate('2025-01-01'),
					quantity: d('1'),
					unitPrice: d('1000'),
					grossAmount: d('1000')
				},
				{
					assetId: multiLot.id,
					type: 'BUY',
					date: toIsoDate('2025-06-01'),
					quantity: d('1'),
					unitPrice: d('1050'),
					grossAmount: d('1050')
				}
			])
			.run();

		// 3. Single BUY + partial SELL (locked because of disposal) + CDI_PLUS 0% vs AI CDI_PCT 100%
		const [partialSold] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CDB Parcial',
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: partialSold.id,
				indexer: 'CDI_PLUS',
				rate: d('0'),
				maturityDate: null
			})
			.run();
		conn.db
			.insert(transactions)
			.values([
				{
					assetId: partialSold.id,
					type: 'BUY',
					date: toIsoDate('2025-01-01'),
					quantity: d('10'),
					unitPrice: d('1000'),
					grossAmount: d('10000')
				},
				{
					assetId: partialSold.id,
					type: 'SELL',
					date: toIsoDate('2025-09-01'),
					quantity: d('4'),
					unitPrice: d('1100'),
					grossAmount: d('4400')
				}
			])
			.run();

		// Duplicate same-date manual valuation on singleLot to verify context deduplication
		conn.db
			.insert(manualValuations)
			.values([
				{ assetId: singleLot.id, date: toIsoDate('2026-11-01'), unitPrice: d('1050') },
				{ assetId: singleLot.id, date: toIsoDate('2026-11-01'), unitPrice: d('1060') }
			])
			.run();

		const matchContext = loadFixedIncomeMatchContext(ctx);
		const singleCand = matchContext.existingAssets.find((a) => a.id === singleLot.id)!;
		const partialCand = matchContext.existingAssets.find((a) => a.id === partialSold.id)!;
		expect(singleCand.hasNonBuyTransactions).toBe(false);
		expect(singleCand.valuations).toEqual([{ date: '2026-11-01', marketValue: 5300 }]);
		expect(partialCand.hasNonBuyTransactions).toBe(true);

		const payload = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: singleLot.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'CDB Limpo Atualizado',
					rfType: 'CDB',
					ticker: 'NOVO99', // must NOT overwrite existing ORIG01
					issuer: 'Banco B',
					indexer: 'CDI_PCT',
					ratePercent: 112, // fills DB 0% because indexer matches CDI_PCT
					buyDate: '2025-02-05',
					maturityDate: '2030-01-01', // must NOT overwrite existing 2028-01-01
					investedAmount: 5500, // updates single BUY -> unitPrice 5500 / 5 = 1100
					marketValue: null, // leaves existing manual_valuations untouched
					quantity: null
				},
				{
					included: true,
					targetAssetId: multiLot.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'Tesouro Selic 2029',
					rfType: 'TESOURO',
					ticker: null,
					issuer: null,
					indexer: 'SELIC_PLUS',
					ratePercent: 0.15, // must NOT overwrite valid SELIC_PLUS 0%
					buyDate: '2025-01-02', // must NOT mutate multi-lot transactions
					maturityDate: '2029-03-01',
					investedAmount: 2500,
					marketValue: null, // no-op row -> counted as skipped
					quantity: null
				},
				{
					included: true,
					targetAssetId: partialSold.id,
					statementDate: '2026-12-09',
					brokerId: null,
					name: 'CDB Parcial',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'CDI_PCT',
					ratePercent: 100, // must NOT overwrite CDI_PLUS 0%
					buyDate: '2025-02-01', // must NOT mutate BUY when SELL exists
					maturityDate: null,
					investedAmount: 6000,
					marketValue: 6600, // unitPrice = 6600 / 6 remaining = 1100
					quantity: null
				}
			]
		});

		const summary = applyFixedIncomeImport(ctx, payload);
		// singleLot and partialSold mutated; multiLot had 0 writes so counted as skipped
		expect(summary.updated).toBe(2);
		expect(summary.skipped).toBe(1);
		expect(summary.warnings).toEqual([]);

		// Verify singleLot
		const singleAfter = conn.db.select().from(assets).where(eq(assets.id, singleLot.id)).get()!;
		expect(singleAfter.name).toBe('CDB Limpo Atualizado');
		expect(singleAfter.issuer).toBe('Banco B');
		expect(singleAfter.rfType).toBe('CDB');
		expect(singleAfter.ticker).toBe('ORIG01');

		const singleTerms = conn.db
			.select()
			.from(fixedIncomeTerms)
			.where(eq(fixedIncomeTerms.assetId, singleLot.id))
			.get()!;
		expect(singleTerms.rate.eq(d('1.12'))).toBe(true);
		expect(singleTerms.maturityDate).toBe('2028-01-01');

		const singleTxs = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, singleLot.id))
			.all();
		expect(singleTxs).toHaveLength(1);
		expect(singleTxs[0].date).toBe('2025-02-05');
		expect(singleTxs[0].grossAmount.eq(d('5500'))).toBe(true);
		expect(singleTxs[0].quantity?.eq(d('5'))).toBe(true);
		expect(singleTxs[0].unitPrice?.eq(d('1100'))).toBe(true);

		// Existing valuations left untouched when marketValue === null
		expect(
			conn.db
				.select()
				.from(manualValuations)
				.where(eq(manualValuations.assetId, singleLot.id))
				.all()
		).toHaveLength(2);

		// Verify multiLot untouched
		const multiTerms = conn.db
			.select()
			.from(fixedIncomeTerms)
			.where(eq(fixedIncomeTerms.assetId, multiLot.id))
			.get()!;
		expect(multiTerms.rate.eq(d('0'))).toBe(true);
		const multiTxs = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, multiLot.id))
			.all();
		expect(multiTxs[0].grossAmount.eq(d('1000'))).toBe(true);

		// Verify partialSold locked BUY + protected rate + valuation on open qty 6
		const partialTerms = conn.db
			.select()
			.from(fixedIncomeTerms)
			.where(eq(fixedIncomeTerms.assetId, partialSold.id))
			.get()!;
		expect(partialTerms.rate.eq(d('0'))).toBe(true);
		const partialBuy = conn.db
			.select()
			.from(transactions)
			.where(eq(transactions.assetId, partialSold.id))
			.all()
			.find((tx) => tx.type === 'BUY')!;
		expect(partialBuy.grossAmount.eq(d('10000'))).toBe(true);
		const partialVals = conn.db
			.select()
			.from(manualValuations)
			.where(eq(manualValuations.assetId, partialSold.id))
			.all();
		expect(partialVals).toHaveLength(1);
		expect(partialVals[0].unitPrice.eq(d('1100'))).toBe(true);
	});

	it('writes distinct per-row valuation dates and brokers across a multi-broker batch and rejects foreign brokerIds', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');
		const bob = createTestUserDb(conn, 'bob');

		const [btg] = conn.db
			.insert(brokers)
			.values({ userId: alice.userId, name: 'BTG Pactual' })
			.returning({ id: brokers.id })
			.all();
		const [xp] = conn.db
			.insert(brokers)
			.values({ userId: alice.userId, name: 'XP' })
			.returning({ id: brokers.id })
			.all();
		const [bobBroker] = conn.db
			.insert(brokers)
			.values({ userId: bob.userId, name: 'Corretora Bob' })
			.returning({ id: brokers.id })
			.all();

		const [blankBrokerAsset] = conn.db
			.insert(assets)
			.values({
				userId: alice.userId,
				name: 'LCI Sem Corretora',
				brokerId: null,
				assetClass: 'RENDA_FIXA',
				rfType: 'LCI',
				taxRegime: 'EXEMPT'
			})
			.returning({ id: assets.id })
			.all();
		conn.db
			.insert(fixedIncomeTerms)
			.values({ assetId: blankBrokerAsset.id, indexer: 'CDI_PCT', rate: d('0.92') })
			.run();
		conn.db
			.insert(transactions)
			.values({
				assetId: blankBrokerAsset.id,
				type: 'BUY',
				date: toIsoDate('2025-04-01'),
				quantity: d('1'),
				unitPrice: d('5000'),
				grossAmount: d('5000')
			})
			.run();

		// Cross-tenant brokerId on an included row must reject atomically
		const foreignPayload = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: null,
					statementDate: '2026-12-10',
					brokerId: bobBroker.id,
					name: 'CDB Invasor',
					rfType: 'CDB',
					ticker: null,
					issuer: null,
					indexer: 'PRE',
					ratePercent: 12,
					buyDate: '2025-01-01',
					maturityDate: null,
					investedAmount: 1000,
					marketValue: 1050,
					quantity: null
				}
			]
		});
		expect(() => applyFixedIncomeImport(alice, foreignPayload)).toThrow(/Corretora selecionada/);

		const multiPayload = confirmFixedIncomeImportSchema.parse({
			rows: [
				{
					included: true,
					targetAssetId: null,
					statementDate: '2026-12-11',
					brokerId: btg.id,
					name: 'CDB BTG',
					rfType: 'CDB',
					ticker: null,
					issuer: 'BTG',
					indexer: 'CDI_PCT',
					ratePercent: 105,
					buyDate: '2025-05-01',
					maturityDate: '2028-05-01',
					investedAmount: 8000,
					marketValue: 8400,
					quantity: null
				},
				{
					included: true,
					targetAssetId: blankBrokerAsset.id,
					statementDate: '2026-12-09',
					brokerId: xp.id,
					name: 'LCI Sem Corretora',
					rfType: 'LCI',
					ticker: null,
					issuer: null,
					indexer: 'CDI_PCT',
					ratePercent: 92,
					buyDate: '2025-04-01',
					maturityDate: null,
					investedAmount: 5000,
					marketValue: 5350,
					quantity: null
				}
			]
		});

		const summary = applyFixedIncomeImport(alice, multiPayload);
		expect(summary).toEqual({
			created: 1,
			updated: 1,
			skipped: 0,
			warnings: [],
			valuationDates: ['2026-12-09', '2026-12-11']
		});

		const allAliceAssets = conn.db
			.select()
			.from(assets)
			.where(eq(assets.userId, alice.userId))
			.all();
		const createdBtg = allAliceAssets.find((a) => a.name === 'CDB BTG')!;
		const updatedXp = allAliceAssets.find((a) => a.id === blankBrokerAsset.id)!;
		expect(createdBtg.brokerId).toBe(btg.id);
		expect(updatedXp.brokerId).toBe(xp.id);

		const btgVals = conn.db
			.select()
			.from(manualValuations)
			.where(eq(manualValuations.assetId, createdBtg.id))
			.all();
		const xpVals = conn.db
			.select()
			.from(manualValuations)
			.where(eq(manualValuations.assetId, updatedXp.id))
			.all();
		expect(btgVals.map((v) => v.date)).toEqual(['2026-12-11']);
		expect(xpVals.map((v) => v.date)).toEqual(['2026-12-09']);
	});
});
