import { afterEach, describe, expect, it } from 'vitest';
import {
	assertPendingProposalMessage,
	deleteConversation,
	getConversation,
	listConversations,
	persistChatExchange,
	updateMessageProposalStatus
} from '#lib/server/ai/conversations';
import type { DbConnection } from '#lib/server/db';
import { aiMessages } from '#lib/server/db/schema';
import { toIsoDate } from '#lib/utils/date';
import { createTestUserDb, openTestDb } from '../helpers/db';

describe('AI conversations SQLite persistence', () => {
	let conn: DbConnection | null = null;

	afterEach(() => {
		conn?.sqlite.close();
		conn = null;
	});

	it('creates threads, persists ordered exchanges, and enforces per-user isolation', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');
		const bob = createTestUserDb(conn, 'bob');

		const first = persistChatExchange(alice, {
			conversationId: null,
			userContent: 'Olá assistente, tudo bem?',
			assistantContent: 'Tudo ótimo! Como posso ajudar?'
		});

		expect(first.conversation.title).toBe('Olá assistente, tudo bem?');
		expect(first.userMessage.role).toBe('USER');
		expect(first.assistantMessage.role).toBe('ASSISTANT');

		persistChatExchange(alice, {
			conversationId: first.conversation.id,
			userContent: 'Qual é o foco do Crivo?',
			assistantContent: 'Acompanhamento de investimentos e contas.'
		});

		const detail = getConversation(alice, first.conversation.id);
		expect(detail).not.toBeNull();
		expect(detail!.messages.map((m) => [m.role, m.content])).toEqual([
			['USER', 'Olá assistente, tudo bem?'],
			['ASSISTANT', 'Tudo ótimo! Como posso ajudar?'],
			['USER', 'Qual é o foco do Crivo?'],
			['ASSISTANT', 'Acompanhamento de investimentos e contas.']
		]);

		// Tenant isolation: Bob cannot read or delete Alice's conversation
		expect(listConversations(bob)).toEqual([]);
		expect(getConversation(bob, first.conversation.id)).toBeNull();
		expect(deleteConversation(bob, first.conversation.id)).toBe(false);

		// Alice can delete her own conversation and cascade removes all messages
		expect(deleteConversation(alice, first.conversation.id)).toBe(true);
		expect(listConversations(alice)).toEqual([]);
		expect(conn.db.select().from(aiMessages).all()).toEqual([]);
	});

	it('truncates long opening messages into concise single-line thread titles', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');

		const longPrompt =
			'Quero analisar minha carteira inteira de renda fixa\ncom foco em CDBs, LCIs e CRIs para o próximo ano inteiro';
		const saved = persistChatExchange(alice, {
			conversationId: null,
			userContent: longPrompt,
			assistantContent: 'Vamos lá!'
		});

		expect(saved.conversation.title.length).toBeLessThanOrEqual(60);
		expect(saved.conversation.title.includes('\n')).toBe(false);
		expect(saved.conversation.title.endsWith('…')).toBe(true);
	});

	it('persists attachment metadata and proposals and blocks duplicate or cross-tenant confirmation', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');
		const bob = createTestUserDb(conn, 'bob');

		const saved = persistChatExchange(alice, {
			conversationId: null,
			userContent: 'Documento anexado: extrato.pdf',
			assistantContent: 'Extraí 1 posição.',
			userAttachments: [{ filename: 'extrato.pdf', mimeType: 'application/pdf', sizeBytes: 12345 }],
			assistantProposal: {
				kind: 'fixed_income_import',
				data: {
					skippedNonRfCount: 0,
					rows: []
				}
			},
			fallbackTitle: 'extrato.pdf'
		});

		expect(saved.userMessage.attachments).toEqual([
			{ filename: 'extrato.pdf', mimeType: 'application/pdf', sizeBytes: 12345 }
		]);
		expect(saved.assistantMessage.proposalStatus).toBe('PENDING');

		// Cross-tenant access must fail
		expect(() => {
			assertPendingProposalMessage(bob, saved.assistantMessage.id);
		}).toThrow(/não encontrada/);

		const summary = {
			created: 1,
			updated: 0,
			skipped: 0,
			warnings: [],
			valuationDates: [toIsoDate('2026-12-09')]
		};
		const resultEnvelope = { kind: 'fixed_income_import' as const, data: summary };
		const confirmed = updateMessageProposalStatus(
			alice,
			saved.assistantMessage.id,
			'CONFIRMED',
			resultEnvelope,
			'fixed_income_import'
		);
		expect(confirmed.proposalStatus).toBe('CONFIRMED');
		expect(confirmed.proposalResult).toEqual(resultEnvelope);

		// Second confirm or dismiss on already-processed proposal must be rejected
		expect(() =>
			updateMessageProposalStatus(alice, saved.assistantMessage.id, 'CONFIRMED', resultEnvelope)
		).toThrow(/já foi processada/);
		expect(() =>
			updateMessageProposalStatus(alice, saved.assistantMessage.id, 'DISMISSED')
		).toThrow(/já foi processada/);
	});

	it('persists and updates provider session metadata and pending tool calls atomically', () => {
		conn = openTestDb();
		const alice = createTestUserDb(conn, 'alice');

		const turn1 = persistChatExchange(alice, {
			conversationId: null,
			userContent: 'Importe este extrato.',
			assistantContent: 'Extraí 1 posição.',
			providerSessionId: 'int-001',
			providerSessionModel: 'gemini-2.5-flash',
			pendingToolCalls: [{ id: 'call-1', name: 'propose_fixed_income_positions' }]
		});

		const afterTurn1 = getConversation(alice, turn1.conversation.id);
		expect(afterTurn1?.sessionId).toBe('int-001');
		expect(afterTurn1?.sessionModel).toBe('gemini-2.5-flash');
		expect(afterTurn1?.pendingToolCalls).toEqual([
			{
				id: 'call-1',
				name: 'propose_fixed_income_positions',
				messageId: turn1.assistantMessage.id
			}
		]);

		persistChatExchange(alice, {
			conversationId: turn1.conversation.id,
			userContent: 'Obrigado!',
			assistantContent: 'Por nada!',
			providerSessionId: 'int-002',
			providerSessionModel: 'gemini-2.5-flash',
			pendingToolCalls: []
		});

		const afterTurn2 = getConversation(alice, turn1.conversation.id);
		expect(afterTurn2?.sessionId).toBe('int-002');
		expect(afterTurn2?.pendingToolCalls).toEqual([]);
	});
});
