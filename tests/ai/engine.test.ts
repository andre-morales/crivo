import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as GenAiModule from '@google/genai';

const generateContentMock = vi.hoisted(() => vi.fn());
const googleGenAIConstructorMock = vi.hoisted(() => vi.fn());

vi.mock('@google/genai', async (importOriginal) => {
	const actual = await importOriginal<typeof GenAiModule>();
	class MockGoogleGenAI {
		public models = {
			generateContent: generateContentMock
		};

		public constructor(opts: unknown) {
			googleGenAIConstructorMock(opts);
		}
	}
	return {
		...actual,
		GoogleGenAI: MockGoogleGenAI
	};
});

import { ApiError } from '@google/genai';
import { FIXED_INCOME_IMPORT_JSON_SCHEMA } from '#lib/ai/fixed-income-import-schema';
import { getConversation, listConversations } from '#lib/server/ai/conversations';
import { AiEngineError } from '#lib/server/ai/errors';
import { sendChatMessage } from '#lib/server/ai/facades/chat';
import { extractFixedIncomeFromDocument } from '#lib/server/ai/facades/extract-fixed-income';
import { createDb, type DbConnection, runMigrations, type UserDb } from '#lib/server/db';
import { assets, brokers, fixedIncomeTerms, transactions, users } from '#lib/server/db/schema';
import { saveGeminiPreferences } from '#lib/server/preferences';
import { toIsoDate } from '#lib/utils/date';
import { d } from '#lib/utils/decimal';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function createTestUserDb(conn: DbConnection, username = 'tester'): UserDb {
	const user = conn.db
		.insert(users)
		.values({ username, passwordHash: 'scrypt:00:00' })
		.returning({ id: users.id })
		.get();
	return { db: conn.db, userId: user.id };
}

describe('AI chat engine façade', () => {
	let conn: DbConnection | null = null;

	beforeEach(() => {
		generateContentMock.mockReset();
		googleGenAIConstructorMock.mockReset();
	});

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('rejects requests when provider API key or model is not configured', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);

		await expect(sendChatMessage(ctx, { conversationId: null, message: 'Olá' })).rejects.toThrow(
			AiEngineError
		);

		saveGeminiPreferences(ctx, { apiKey: 'AIza-key', model: '' });
		await expect(sendChatMessage(ctx, { conversationId: null, message: 'Olá' })).rejects.toThrow(
			/Selecione um modelo Gemini/
		);

		expect(listConversations(ctx)).toEqual([]);
	});

	it('sends multi-turn history through the active driver and persists both messages', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		generateContentMock
			.mockResolvedValueOnce({ text: 'Olá! Sou o assistente do Crivo.' })
			.mockResolvedValueOnce({ text: 'CDB é um Certificado de Depósito Bancário.' });

		const turn1 = await sendChatMessage(ctx, {
			conversationId: null,
			message: 'Oi!'
		});

		expect(googleGenAIConstructorMock).toHaveBeenCalledWith({ apiKey: 'AIza-secret' });
		expect(generateContentMock).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				model: 'gemini-2.5-flash',
				contents: [{ role: 'user', parts: [{ text: 'Oi!' }] }]
			})
		);
		expect(turn1.assistantMessage.content).toBe('Olá! Sou o assistente do Crivo.');

		const turn2 = await sendChatMessage(ctx, {
			conversationId: turn1.conversation.id,
			message: 'O que é CDB?'
		});

		expect(generateContentMock).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				model: 'gemini-2.5-flash',
				contents: [
					{ role: 'user', parts: [{ text: 'Oi!' }] },
					{ role: 'model', parts: [{ text: 'Olá! Sou o assistente do Crivo.' }] },
					{ role: 'user', parts: [{ text: 'O que é CDB?' }] }
				]
			})
		);

		const detail = getConversation(ctx, turn2.conversation.id);
		expect(detail?.messages).toHaveLength(4);
	});

	it('translates driver ApiError responses without leaving orphaned threads', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-bad', model: 'gemini-2.5-flash' });

		generateContentMock.mockRejectedValueOnce(new ApiError({ message: 'Forbidden', status: 403 }));
		await expect(sendChatMessage(ctx, { conversationId: null, message: 'Teste' })).rejects.toThrow(
			/Chave de API do Gemini inválida/
		);

		generateContentMock.mockRejectedValueOnce(new ApiError({ message: 'Quota', status: 429 }));
		await expect(sendChatMessage(ctx, { conversationId: null, message: 'Teste' })).rejects.toThrow(
			/Limite de requisições/
		);

		expect(listConversations(ctx)).toEqual([]);
	});

	it('rejects blank messages and unknown conversation IDs', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-key', model: 'gemini-2.5-flash' });

		await expect(sendChatMessage(ctx, { conversationId: null, message: '   ' })).rejects.toThrow(
			/Digite uma mensagem/
		);

		await expect(sendChatMessage(ctx, { conversationId: 999, message: 'Oi' })).rejects.toThrow(
			/Conversa não encontrada/
		);
	});
});

describe('AI structured-output fixed-income document façade', () => {
	let conn: DbConnection | null = null;
	const validPdfBytes = new TextEncoder().encode('%PDF-1.7\n%mock-statement');
	const validDocxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

	beforeEach(() => {
		generateContentMock.mockReset();
		googleGenAIConstructorMock.mockReset();
	});

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('sends canonical JSON schema with inline document and matches extracted rows against SQLite assets', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const [broker] = conn.db
			.insert(brokers)
			.values({ userId: ctx.userId, name: 'BTG Pactual' })
			.returning({ id: brokers.id })
			.all();

		const [existingAsset] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CRI Direcional IPCA + 7%',
				ticker: 'CRI025001',
				brokerId: broker.id,
				assetClass: 'RENDA_FIXA',
				rfType: 'CRI',
				taxRegime: 'EXEMPT',
				issuer: 'True Securitizadora'
			})
			.returning({ id: assets.id })
			.all();

		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: existingAsset.id,
				indexer: 'IPCA_PLUS',
				rate: d('0.07'),
				maturityDate: toIsoDate('2030-05-15')
			})
			.run();

		conn.db
			.insert(transactions)
			.values({
				assetId: existingAsset.id,
				type: 'BUY',
				date: toIsoDate('2025-05-20'),
				quantity: d('10'),
				unitPrice: d('1000'),
				grossAmount: d('10000')
			})
			.run();

		generateContentMock.mockResolvedValueOnce({
			text: JSON.stringify({
				statementDate: '2026-12-09',
				brokerName: 'BTG Pactual',
				skippedNonRfCount: 1,
				positions: [
					{
						name: 'CRI Direcional IPCA + 7,00%',
						rfType: 'CRI',
						ticker: 'CRI025001',
						issuer: 'True Securitizadora',
						indexer: 'IPCA_PLUS',
						ratePercent: 7,
						buyDate: '2025-05-20',
						maturityDate: '2030-05-15',
						investedAmount: 10000,
						grossValue: 11250,
						irAmount: 0,
						netValue: 11250,
						marketValue: 11100,
						quantity: 10
					}
				]
			})
		});

		const proposal = await extractFixedIncomeFromDocument(ctx, {
			filename: 'extrato-btg.pdf',
			mimeType: 'application/pdf',
			bytes: validPdfBytes
		});

		expect(generateContentMock).toHaveBeenCalledTimes(1);
		const requestPayload = generateContentMock.mock.calls[0][0] as {
			model: string;
			config: { responseMimeType: string; responseJsonSchema: unknown };
		};
		expect(requestPayload.model).toBe('gemini-2.5-flash');
		expect(requestPayload.config.responseMimeType).toBe('application/json');
		expect(requestPayload.config.responseJsonSchema).toEqual(FIXED_INCOME_IMPORT_JSON_SCHEMA);

		expect(proposal.statementDate).toBe('2026-12-09');
		expect(proposal.suggestedBrokerId).toBe(broker.id);
		expect(proposal.skippedNonRfCount).toBe(1);
		expect(proposal.rows).toHaveLength(1);
		expect(proposal.rows[0].suggestedAssetId).toBe(existingAsset.id);
		expect(proposal.rows[0].confidence).toBe('HIGH');
	});

	it('accepts non-PDF documents such as DOCX across both chat and structured extraction', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const extractedPayload = {
			statementDate: '2026-12-09',
			brokerName: 'XP Investimentos',
			skippedNonRfCount: 0,
			positions: [
				{
					name: 'LCI Banco Inter 92% CDI',
					rfType: 'LCI',
					ticker: null,
					issuer: 'Banco Inter',
					indexer: 'CDI_PCT',
					ratePercent: 92,
					buyDate: '2026-01-10',
					maturityDate: '2028-01-10',
					investedAmount: 8000,
					grossValue: 8450,
					irAmount: 0,
					netValue: 8450,
					marketValue: 8450,
					quantity: null
				}
			]
		};

		generateContentMock.mockResolvedValueOnce({ text: JSON.stringify(extractedPayload) });
		const structured = await extractFixedIncomeFromDocument(ctx, {
			filename: 'extrato-xp.docx',
			mimeType: null,
			bytes: validDocxBytes
		});

		expect(structured.rows).toHaveLength(1);
		const structuredCall = generateContentMock.mock.calls[0][0] as {
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }>;
		};
		expect(structuredCall.contents[0].parts[0].inlineData?.mimeType).toBe(DOCX_MIME);

		generateContentMock.mockResolvedValueOnce({
			text: 'Recebi seu documento Word.',
			functionCalls: []
		});
		const chatTurn = await sendChatMessage(ctx, {
			conversationId: null,
			message: '',
			document: {
				filename: 'carteira.docx',
				mimeType: DOCX_MIME,
				bytes: validDocxBytes
			}
		});

		expect(chatTurn.userMessage.content).toBe('Documento anexado: carteira.docx');
		expect(chatTurn.userMessage.attachments).toEqual([
			{
				filename: 'carteira.docx',
				mimeType: DOCX_MIME,
				sizeBytes: validDocxBytes.byteLength
			}
		]);
		const chatCall = generateContentMock.mock.calls[1][0] as {
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }>;
		};
		expect(chatCall.contents[0].parts[0].inlineData?.mimeType).toBe(DOCX_MIME);
	});

	it('rejects empty, unsupported, invalid-PDF, oversized, or malformed structured responses', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'vazio.pdf',
				mimeType: 'application/pdf',
				bytes: new Uint8Array()
			})
		).rejects.toThrow(/vazio/);

		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'arquivo.zip',
				mimeType: 'application/zip',
				bytes: new TextEncoder().encode('PK...')
			})
		).rejects.toThrow(/não suportado/);

		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'falso.pdf',
				mimeType: 'application/pdf',
				bytes: new TextEncoder().encode('not-a-pdf')
			})
		).rejects.toThrow(/PDF válido/);

		const oversized = new Uint8Array(20 * 1024 * 1024 + 1);
		oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'grande.pdf',
				mimeType: 'application/pdf',
				bytes: oversized
			})
		).rejects.toThrow(/20 MB/);

		generateContentMock.mockResolvedValueOnce({ text: '{bad-json' });
		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'extrato.pdf',
				mimeType: 'application/pdf',
				bytes: validPdfBytes
			})
		).rejects.toThrow(/JSON válido/);

		generateContentMock.mockResolvedValueOnce({ text: JSON.stringify({ wrong: true }) });
		await expect(
			extractFixedIncomeFromDocument(ctx, {
				filename: 'extrato.pdf',
				mimeType: 'application/pdf',
				bytes: validPdfBytes
			})
		).rejects.toThrow(/formato esperado/);
	});

	it('produces the exact same proposal via Function Calling façade in chat as Structured Output', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const [broker] = conn.db
			.insert(brokers)
			.values({ userId: ctx.userId, name: 'XP Investimentos' })
			.returning({ id: brokers.id })
			.all();

		const [existingAsset] = conn.db
			.insert(assets)
			.values({
				userId: ctx.userId,
				name: 'CDB Banco Inter 110% CDI',
				ticker: 'CDB9001',
				brokerId: broker.id,
				assetClass: 'RENDA_FIXA',
				rfType: 'CDB',
				taxRegime: 'REGRESSIVE_RF',
				issuer: 'Banco Inter'
			})
			.returning({ id: assets.id })
			.all();

		conn.db
			.insert(fixedIncomeTerms)
			.values({
				assetId: existingAsset.id,
				indexer: 'CDI_PCT',
				rate: d('1.1'),
				maturityDate: toIsoDate('2028-08-01')
			})
			.run();

		conn.db
			.insert(transactions)
			.values({
				assetId: existingAsset.id,
				type: 'BUY',
				date: toIsoDate('2025-08-01'),
				quantity: d('1'),
				unitPrice: d('5000'),
				grossAmount: d('5000')
			})
			.run();

		const extractedPayload = {
			statementDate: '2026-12-09',
			brokerName: 'XP Investimentos',
			skippedNonRfCount: 2,
			positions: [
				{
					name: 'CDB Banco Inter 110% CDI',
					rfType: 'CDB',
					ticker: 'CDB9001',
					issuer: 'Banco Inter',
					indexer: 'CDI_PCT',
					ratePercent: 110,
					buyDate: '2025-08-01',
					maturityDate: '2028-08-01',
					investedAmount: 5000,
					grossValue: 5620,
					irAmount: 108.5,
					netValue: 5511.5,
					marketValue: 5590,
					quantity: null
				}
			]
		};

		// 1. Structured Output façade
		generateContentMock.mockResolvedValueOnce({ text: JSON.stringify(extractedPayload) });
		const structuredProposal = await extractFixedIncomeFromDocument(ctx, {
			filename: 'extrato-xp.pdf',
			mimeType: 'application/pdf',
			bytes: validPdfBytes
		});

		// 2. Function Calling façade (document-only upload with empty text)
		generateContentMock.mockResolvedValueOnce({
			text: '',
			functionCalls: [
				{
					name: 'propose_fixed_income_positions',
					args: extractedPayload
				}
			]
		});
		const chatTurn = await sendChatMessage(ctx, {
			conversationId: null,
			message: '',
			document: {
				filename: 'extrato-xp.pdf',
				mimeType: 'application/pdf',
				bytes: validPdfBytes
			}
		});

		const chatRequest = generateContentMock.mock.calls[1][0] as {
			config: { tools: Array<{ functionDeclarations: Array<{ parametersJsonSchema: unknown }> }> };
		};
		expect(chatRequest.config.tools[0].functionDeclarations[0].parametersJsonSchema).toEqual(
			FIXED_INCOME_IMPORT_JSON_SCHEMA
		);

		expect(chatTurn.userMessage.attachments).toEqual([
			{
				filename: 'extrato-xp.pdf',
				mimeType: 'application/pdf',
				sizeBytes: validPdfBytes.byteLength
			}
		]);
		expect(chatTurn.assistantMessage.proposalStatus).toBe('PENDING');
		expect(chatTurn.assistantMessage.proposal).toEqual({
			kind: 'fixed_income_import',
			data: structuredProposal
		});
		expect(chatTurn.assistantMessage.content).toContain('Extraí 1 posição de Renda Fixa');
		expect(chatTurn.assistantMessage.content).toContain('2 posições de outras classes');
	});
});
