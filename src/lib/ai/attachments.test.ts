import { describe, expect, it } from 'vitest';
import {
	MAX_DOCUMENT_BYTES,
	MAX_DOCUMENT_COUNT,
	resolveDocumentMimeType,
	SUPPORTED_DOCUMENT_ACCEPT,
	validateStagedDocuments
} from './attachments';

describe('document attachments helpers', () => {
	it('exports a 20 MB per-file limit, 5-document cap, and HTML accept list including pdf and docx', () => {
		expect(MAX_DOCUMENT_BYTES).toBe(20 * 1024 * 1024);
		expect(MAX_DOCUMENT_COUNT).toBe(5);
		expect(SUPPORTED_DOCUMENT_ACCEPT).toContain('.pdf');
		expect(SUPPORTED_DOCUMENT_ACCEPT).toContain('.docx');
		expect(SUPPORTED_DOCUMENT_ACCEPT).toContain('.xlsx');
	});

	it('resolves supported MIME types from declared media types and aliases', () => {
		expect(resolveDocumentMimeType('extrato.pdf', 'application/pdf')).toBe('application/pdf');
		expect(
			resolveDocumentMimeType(
				'relatorio.docx',
				'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			)
		).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
		expect(resolveDocumentMimeType('notas.txt', 'text/plain; charset=utf-8')).toBe('text/plain');
		expect(resolveDocumentMimeType('doc.rtf', 'application/rtf')).toBe('text/rtf');
		expect(resolveDocumentMimeType('README.md', 'text/md')).toBe('text/markdown');
	});

	it('falls back to filename extension when browser omits or sends generic MIME type', () => {
		expect(resolveDocumentMimeType('extrato.docx', '')).toBe(
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
		);
		expect(resolveDocumentMimeType('planilha.xlsx', 'application/octet-stream')).toBe(
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		);
		expect(resolveDocumentMimeType('POSICAO.CSV', null)).toBe('text/csv');
		expect(resolveDocumentMimeType('foto.JPEG', undefined)).toBe('image/jpeg');
	});

	it('rejects unsupported file formats', () => {
		expect(resolveDocumentMimeType('archive.zip', 'application/zip')).toBeNull();
		expect(resolveDocumentMimeType('program.exe', 'application/octet-stream')).toBeNull();
		expect(resolveDocumentMimeType('noextension', '')).toBeNull();
	});

	it('validates staged document batches against count, size, empty, and MIME rules', () => {
		const validPdf = { name: 'extrato.pdf', type: 'application/pdf', size: 1024 };
		expect(validateStagedDocuments(0, [validPdf])).toBeNull();
		expect(validateStagedDocuments(4, [validPdf])).toBeNull();
		expect(validateStagedDocuments(4, [validPdf, validPdf])).toContain('Máximo de 5 documentos');
		expect(
			validateStagedDocuments(0, [{ name: 'vazio.pdf', type: 'application/pdf', size: 0 }])
		).toContain('vazio');
		expect(
			validateStagedDocuments(0, [
				{ name: 'grande.pdf', type: 'application/pdf', size: MAX_DOCUMENT_BYTES + 1 }
			])
		).toContain('20 MB');
		expect(
			validateStagedDocuments(0, [{ name: 'arquivo.zip', type: 'application/zip', size: 100 }])
		).toContain('não suportado');
	});
});
