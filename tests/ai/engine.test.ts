/* eslint-disable camelcase -- @google/genai Interactions API uses snake_case wire properties */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as GenAiModule from '@google/genai';

const interactionsCreateMock = vi.hoisted(() => vi.fn());
const googleGenAIConstructorMock = vi.hoisted(() => vi.fn());

vi.mock('@google/genai', async (importOriginal) => {
	const actual = await importOriginal<typeof GenAiModule>();
	class MockGoogleGenAI {
		public interactions = {
			create: interactionsCreateMock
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
import {
	getConversation,
	listConversations,
	updateMessageProposalStatus
} from '#lib/server/ai/conversations';
import { AiEngineError } from '#lib/server/ai/errors';
import { sendChatMessage } from '#lib/server/ai/facades/chat';
import { extractFixedIncomeFromDocuments } from '#lib/server/ai/facades/extract-fixed-income';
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

describe('AI chat engine façade (Interactions API)', () => {
	let conn: DbConnection | null = null;

	beforeEach(() => {
		interactionsCreateMock.mockReset();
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

	it('chains multi-turn conversations via previous_interaction_id and persists session state', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		interactionsCreateMock
			.mockResolvedValueOnce({
				id: 'int-1',
				status: 'completed',
				output_text: 'Olá! Sou o assistente do Crivo.',
				steps: []
			})
			.mockResolvedValueOnce({
				id: 'int-2',
				status: 'completed',
				output_text: 'CDB é um Certificado de Depósito Bancário.',
				steps: []
			});

		const turn1 = await sendChatMessage(ctx, {
			conversationId: null,
			message: 'Oi!'
		});

		expect(googleGenAIConstructorMock).toHaveBeenCalledWith({ apiKey: 'AIza-secret' });
		expect(interactionsCreateMock).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				model: 'gemini-2.5-flash',
				store: true,
				input: [{ type: 'user_input', content: [{ type: 'text', text: 'Oi!' }] }]
			})
		);
		expect(turn1.assistantMessage.content).toBe('Olá! Sou o assistente do Crivo.');

		const turn2 = await sendChatMessage(ctx, {
			conversationId: turn1.conversation.id,
			message: 'O que é CDB?'
		});

		expect(interactionsCreateMock).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				model: 'gemini-2.5-flash',
				store: true,
				previous_interaction_id: 'int-1',
				input: [{ type: 'user_input', content: [{ type: 'text', text: 'O que é CDB?' }] }]
			})
		);

		const detail = getConversation(ctx, turn2.conversation.id);
		expect(detail?.messages).toHaveLength(4);
		expect(detail?.sessionId).toBe('int-2');
		expect(detail?.sessionModel).toBe('gemini-2.5-flash');
	});

	it('sends lazy function_result with proposal outcome on follow-up and falls back cleanly on expiry or model switch', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const extractedPayload = {
			skippedNonRfCount: 0,
			positions: [
				{
					name: 'CDB Banco Inter 110% CDI',
					rfType: 'CDB',
					ticker: null,
					issuer: 'Banco Inter',
					indexer: 'CDI_PCT',
					ratePercent: 110,
					buyDate: '2025-08-01',
					maturityDate: '2028-08-01',
					investedAmount: 5000,
					grossValue: 5500,
					irAmount: 100,
					netValue: 5400,
					marketValue: 5480,
					quantity: null,
					brokerName: 'BTG Pactual',
					statementDate: '2026-12-09'
				}
			]
		};

		// Turn 1: model emits function_call (requires_action)
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-tool-1',
			status: 'requires_action',
			steps: [
				{
					type: 'function_call',
					id: 'call-rf-1',
					name: 'propose_fixed_income_positions',
					arguments: extractedPayload
				}
			]
		});

		const turn1 = await sendChatMessage(ctx, {
			conversationId: null,
			message: 'Importe isso',
			documents: [
				{
					filename: 'extrato.pdf',
					mimeType: 'application/pdf',
					bytes: new TextEncoder().encode('%PDF-1.7')
				}
			]
		});

		// Simulate user confirming the proposal before sending Turn 2
		updateMessageProposalStatus(
			ctx,
			turn1.assistantMessage.id,
			'CONFIRMED',
			{
				kind: 'fixed_income_import',
				data: {
					created: 1,
					updated: 0,
					skipped: 0,
					warnings: [],
					valuationDates: [toIsoDate('2026-12-09')]
				}
			},
			'fixed_income_import'
		);

		// Turn 2: chains off int-tool-1 and prepends function_result with CONFIRMED summary
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-tool-2',
			status: 'completed',
			output_text: 'Ótimo, o CDB já está na sua carteira!',
			steps: []
		});

		await sendChatMessage(ctx, {
			conversationId: turn1.conversation.id,
			message: 'Já confirmei, qual a taxa?'
		});

		expect(interactionsCreateMock).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				previous_interaction_id: 'int-tool-1',
				input: [
					{
						type: 'function_result',
						call_id: 'call-rf-1',
						name: 'propose_fixed_income_positions',
						result: { status: 'CONFIRMED', created: 1, updated: 0, skipped: 0, warnings: [] }
					},
					{
						type: 'user_input',
						content: [{ type: 'text', text: 'Já confirmei, qual a taxa?' }]
					}
				]
			})
		);

		// Turn 3: remote session expired (404) -> retries once with full SQLite history including outcome note
		interactionsCreateMock
			.mockRejectedValueOnce({ status: 404, message: 'Interaction not found' })
			.mockResolvedValueOnce({
				id: 'int-fresh-3',
				status: 'completed',
				output_text: 'Foi 110% do CDI.',
				steps: []
			});

		await sendChatMessage(ctx, {
			conversationId: turn1.conversation.id,
			message: 'Repita por favor'
		});

		expect(interactionsCreateMock).toHaveBeenCalledTimes(4);
		const retryPayload = interactionsCreateMock.mock.calls[3][0] as {
			previous_interaction_id?: string;
			input: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
		};
		expect(retryPayload.previous_interaction_id).toBeUndefined();
		expect(retryPayload.input[1].content?.[0].text).toContain('status: CONFIRMED');
		expect(retryPayload.input[1].content?.[0].text).toContain('1 criado(s)');
		expect(getConversation(ctx, turn1.conversation.id)?.sessionId).toBe('int-fresh-3');

		// Turn 4: user switches model in Settings -> proactively replays history without chaining old ID
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-pro' });
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-pro-4',
			status: 'completed',
			output_text: 'Respondendo no Pro.',
			steps: []
		});

		await sendChatMessage(ctx, {
			conversationId: turn1.conversation.id,
			message: 'E agora no Pro?'
		});

		const proPayload = interactionsCreateMock.mock.calls[4][0] as {
			model: string;
			previous_interaction_id?: string;
		};
		expect(proPayload.model).toBe('gemini-2.5-pro');
		expect(proPayload.previous_interaction_id).toBeUndefined();
		expect(getConversation(ctx, turn1.conversation.id)?.sessionModel).toBe('gemini-2.5-pro');
	});

	it('does not blindly retry unrelated 400 errors on chained turns', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-ok-1',
			status: 'completed',
			output_text: 'Oi!',
			steps: []
		});
		const turn1 = await sendChatMessage(ctx, { conversationId: null, message: 'Oi' });

		interactionsCreateMock.mockRejectedValueOnce({
			status: 400,
			message: 'Request payload size exceeds limit'
		});

		await expect(
			sendChatMessage(ctx, { conversationId: turn1.conversation.id, message: 'Outro envio' })
		).rejects.toThrow(/Requisição rejeitada/);

		// Only 2 total calls: Turn 1 + single failed Turn 2 (no double upload retry)
		expect(interactionsCreateMock).toHaveBeenCalledTimes(2);
	});

	it('translates driver ApiError and Interactions statusCode errors without leaving orphaned threads', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-bad', model: 'gemini-2.5-flash' });

		interactionsCreateMock.mockRejectedValueOnce(
			new ApiError({ message: 'Forbidden', status: 403 })
		);
		await expect(sendChatMessage(ctx, { conversationId: null, message: 'Teste' })).rejects.toThrow(
			/Chave de API do Gemini inválida/
		);

		interactionsCreateMock.mockRejectedValueOnce({ statusCode: 429, message: 'Rate limited' });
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

describe('AI structured-output fixed-income document façade (Interactions API)', () => {
	let conn: DbConnection | null = null;
	const validPdfBytes = new TextEncoder().encode('%PDF-1.7\n%mock-statement');

	beforeEach(() => {
		interactionsCreateMock.mockReset();
		googleGenAIConstructorMock.mockReset();
	});

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('sends canonical JSON schema with store=false and matches extracted rows against SQLite assets', async () => {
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

		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-struct-1',
			status: 'completed',
			output_text: JSON.stringify({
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
						quantity: 10,
						brokerName: 'BTG Pactual',
						statementDate: '2026-12-09'
					}
				]
			}),
			steps: []
		});

		const proposal = await extractFixedIncomeFromDocuments(ctx, [
			{
				filename: 'extrato-btg.pdf',
				mimeType: 'application/pdf',
				bytes: validPdfBytes
			}
		]);

		expect(interactionsCreateMock).toHaveBeenCalledTimes(1);
		const requestPayload = interactionsCreateMock.mock.calls[0][0] as {
			model: string;
			store: boolean;
			response_format: unknown;
			input: Array<{ type: string; mime_type?: string }>;
		};
		expect(requestPayload.model).toBe('gemini-2.5-flash');
		expect(requestPayload.store).toBe(false);
		expect(requestPayload.response_format).toEqual(FIXED_INCOME_IMPORT_JSON_SCHEMA);
		expect(requestPayload.input[0].type).toBe('document');
		expect(requestPayload.input[0].mime_type).toBe('application/pdf');

		expect(proposal.skippedNonRfCount).toBe(1);
		expect(proposal.rows).toHaveLength(1);
		expect(proposal.rows[0].statementDate).toBe('2026-12-09');
		expect(proposal.rows[0].suggestedBrokerId).toBe(broker.id);
		expect(proposal.rows[0].suggestedAssetId).toBe(existingAsset.id);
		expect(proposal.rows[0].confidence).toBe('HIGH');
	});
});

describe('AI multi-document batching and façade parity (Interactions API)', () => {
	let conn: DbConnection | null = null;
	const validPdfBytes = new TextEncoder().encode('%PDF-1.7\n%mock-statement');
	const validDocxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
	const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);

	beforeEach(() => {
		interactionsCreateMock.mockReset();
		googleGenAIConstructorMock.mockReset();
	});

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('sends multiple documents in a single Interactions API call for both chat and structured extraction', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const multiPayload = {
			skippedNonRfCount: 0,
			positions: [
				{
					name: 'CDB BTG 105% CDI',
					rfType: 'CDB',
					ticker: null,
					issuer: 'BTG',
					indexer: 'CDI_PCT',
					ratePercent: 105,
					buyDate: '2026-01-10',
					maturityDate: '2028-01-10',
					investedAmount: 5000,
					grossValue: 5200,
					irAmount: 40,
					netValue: 5160,
					marketValue: 5180,
					quantity: null,
					brokerName: 'BTG Pactual',
					statementDate: '2026-12-09'
				},
				{
					name: 'LCI XP 92% CDI',
					rfType: 'LCI',
					ticker: null,
					issuer: 'Banco XP',
					indexer: 'CDI_PCT',
					ratePercent: 92,
					buyDate: '2026-02-10',
					maturityDate: '2028-02-10',
					investedAmount: 8000,
					grossValue: 8450,
					irAmount: 0,
					netValue: 8450,
					marketValue: 8450,
					quantity: null,
					brokerName: 'XP Investimentos',
					statementDate: '2026-12-10'
				}
			]
		};

		// Structured multi-file call: 2 document blocks + 1 prompt text block
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-multi-struct',
			status: 'completed',
			output_text: JSON.stringify(multiPayload),
			steps: []
		});

		const proposal = await extractFixedIncomeFromDocuments(ctx, [
			{ filename: 'extrato-btg.pdf', mimeType: 'application/pdf', bytes: validPdfBytes },
			{ filename: 'print-xp.png', mimeType: 'image/png', bytes: validPngBytes }
		]);
		expect(proposal.rows).toHaveLength(2);
		expect(proposal.rows[0].detectedBrokerName).toBe('BTG Pactual');
		expect(proposal.rows[1].detectedBrokerName).toBe('XP Investimentos');

		const structCall = interactionsCreateMock.mock.calls[0][0] as {
			input: Array<{ type: string; mime_type?: string }>;
		};
		expect(structCall.input).toHaveLength(3);
		expect(structCall.input[0]).toMatchObject({ type: 'document', mime_type: 'application/pdf' });
		expect(structCall.input[1]).toMatchObject({ type: 'image', mime_type: 'image/png' });
		expect(structCall.input[2].type).toBe('text');

		// Chat multi-file call without text: persists both attachments and default plural label
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-multi-chat',
			status: 'completed',
			output_text: 'Recebi os dois arquivos.',
			steps: []
		});
		const chatTurn = await sendChatMessage(ctx, {
			conversationId: null,
			message: '',
			documents: [
				{ filename: 'a.pdf', mimeType: 'application/pdf', bytes: validPdfBytes },
				{ filename: 'b.png', mimeType: 'image/png', bytes: validPngBytes }
			]
		});
		expect(chatTurn.userMessage.attachments).toHaveLength(2);
		expect(chatTurn.userMessage.content).toBe('Documentos anexados: a.pdf, b.png');
		const chatCall = interactionsCreateMock.mock.calls[1][0] as {
			input: Array<{ content: Array<{ type: string }> }>;
		};
		expect(chatCall.input[0].content.map((c) => c.type)).toEqual(['document', 'image', 'text']);
	});

	it('maps document, image, and text attachments to appropriate Interactions API content blocks', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		const extractedPayload = {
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
					quantity: null,
					brokerName: 'XP Investimentos',
					statementDate: '2026-12-09'
				}
			]
		};

		// DOCX -> document block
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-docx',
			status: 'completed',
			output_text: JSON.stringify(extractedPayload),
			steps: []
		});
		const structured = await extractFixedIncomeFromDocuments(ctx, [
			{
				filename: 'extrato-xp.docx',
				mimeType: null,
				bytes: validDocxBytes
			}
		]);
		expect(structured.rows).toHaveLength(1);
		const docxCall = interactionsCreateMock.mock.calls[0][0] as {
			input: Array<{ type: string; mime_type?: string }>;
		};
		expect(docxCall.input[0].type).toBe('document');
		expect(docxCall.input[0].mime_type).toBe(DOCX_MIME);

		// PNG -> image block in chat
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-png',
			status: 'completed',
			output_text: 'Recebi a imagem.',
			steps: []
		});
		await sendChatMessage(ctx, {
			conversationId: null,
			message: '',
			documents: [
				{
					filename: 'print.png',
					mimeType: 'image/png',
					bytes: validPngBytes
				}
			]
		});
		const pngCall = interactionsCreateMock.mock.calls[1][0] as {
			input: Array<{ content: Array<{ type: string; mime_type?: string }> }>;
		};
		expect(pngCall.input[0].content[0].type).toBe('image');
		expect(pngCall.input[0].content[0].mime_type).toBe('image/png');

		// TXT -> decoded UTF-8 text block in chat
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-txt',
			status: 'completed',
			output_text: 'Li o texto.',
			steps: []
		});
		await sendChatMessage(ctx, {
			conversationId: null,
			message: 'Analise',
			documents: [
				{
					filename: 'notas.txt',
					mimeType: 'text/plain',
					bytes: new TextEncoder().encode('CDB 120% CDI')
				}
			]
		});
		const txtCall = interactionsCreateMock.mock.calls[2][0] as {
			input: Array<{ content: Array<{ type: string; text?: string }> }>;
		};
		expect(txtCall.input[0].content[0].type).toBe('text');
		expect(txtCall.input[0].content[0].text).toContain('notas.txt');
		expect(txtCall.input[0].content[0].text).toContain('CDB 120% CDI');
	});

	it('rejects empty batches, >5 documents, empty files, unsupported, oversized, or malformed structured responses', async () => {
		conn = createDb(':memory:');
		runMigrations(conn.db);
		const ctx = createTestUserDb(conn);
		saveGeminiPreferences(ctx, { apiKey: 'AIza-secret', model: 'gemini-2.5-flash' });

		await expect(extractFixedIncomeFromDocuments(ctx, [])).rejects.toThrow(/ao menos um documento/);

		const sixDocs = Array.from({ length: 6 }, (_, i) => ({
			filename: `doc-${i + 1}.pdf`,
			mimeType: 'application/pdf',
			bytes: validPdfBytes
		}));
		await expect(extractFixedIncomeFromDocuments(ctx, sixDocs)).rejects.toThrow(
			/Máximo de 5 documentos/
		);
		await expect(
			sendChatMessage(ctx, { conversationId: null, message: '', documents: sixDocs })
		).rejects.toThrow(/Máximo de 5 documentos/);

		await expect(
			extractFixedIncomeFromDocuments(ctx, [
				{
					filename: 'vazio.pdf',
					mimeType: 'application/pdf',
					bytes: new Uint8Array()
				}
			])
		).rejects.toThrow(/vazio/);

		await expect(
			extractFixedIncomeFromDocuments(ctx, [
				{
					filename: 'arquivo.zip',
					mimeType: 'application/zip',
					bytes: new TextEncoder().encode('PK...')
				}
			])
		).rejects.toThrow(/não suportado/);

		const oversized = new Uint8Array(20 * 1024 * 1024 + 1);
		oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
		await expect(
			extractFixedIncomeFromDocuments(ctx, [
				{
					filename: 'grande.pdf',
					mimeType: 'application/pdf',
					bytes: oversized
				}
			])
		).rejects.toThrow(/20 MB/);

		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-bad-json',
			status: 'completed',
			output_text: '{bad-json',
			steps: []
		});
		await expect(
			extractFixedIncomeFromDocuments(ctx, [
				{
					filename: 'extrato.pdf',
					mimeType: 'application/pdf',
					bytes: validPdfBytes
				}
			])
		).rejects.toThrow(/JSON válido/);

		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-bad-schema',
			status: 'completed',
			output_text: JSON.stringify({ wrong: true }),
			steps: []
		});
		await expect(
			extractFixedIncomeFromDocuments(ctx, [
				{
					filename: 'extrato.pdf',
					mimeType: 'application/pdf',
					bytes: validPdfBytes
				}
			])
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
					quantity: null,
					brokerName: 'XP Investimentos',
					statementDate: '2026-12-09'
				}
			]
		};

		// 1. Structured Output façade
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-struct-2',
			status: 'completed',
			output_text: JSON.stringify(extractedPayload),
			steps: []
		});
		const structuredProposal = await extractFixedIncomeFromDocuments(ctx, [
			{
				filename: 'extrato-xp.pdf',
				mimeType: 'application/pdf',
				bytes: validPdfBytes
			}
		]);

		// 2. Function Calling façade (document-only upload with empty text)
		interactionsCreateMock.mockResolvedValueOnce({
			id: 'int-chat-fc',
			status: 'requires_action',
			steps: [
				{
					type: 'function_call',
					id: 'call-xp-1',
					name: 'propose_fixed_income_positions',
					arguments: extractedPayload
				}
			]
		});
		const chatTurn = await sendChatMessage(ctx, {
			conversationId: null,
			message: '',
			documents: [
				{
					filename: 'extrato-xp.pdf',
					mimeType: 'application/pdf',
					bytes: validPdfBytes
				}
			]
		});

		const chatRequest = interactionsCreateMock.mock.calls[1][0] as {
			tools: Array<{ type: string; name: string; parameters: unknown }>;
		};
		expect(chatRequest.tools[0].type).toBe('function');
		expect(chatRequest.tools[0].parameters).toEqual(FIXED_INCOME_IMPORT_JSON_SCHEMA);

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
