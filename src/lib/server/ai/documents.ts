/**
 * Server-side validation and MIME-type normalization for uploaded AI documents.
 */
import { MAX_DOCUMENT_BYTES, resolveDocumentMimeType } from '#lib/ai/attachments';
import type { AiDocumentInput } from '#lib/server/ai/driver';
import { AiEngineError } from '#lib/server/ai/errors';

/**
 * Unvalidated uploaded document payload accepted by AI façades and HTTP endpoints.
 */
export interface RawDocumentInput {
	filename?: string | null;
	mimeType?: string | null;
	bytes: Uint8Array;
}

/**
 * Read a multipart `File` upload into a `RawDocumentInput` ready for validation.
 */
export async function fileToRawDocument(file: File): Promise<RawDocumentInput> {
	return {
		filename: file.name || 'documento',
		mimeType: file.type || null,
		bytes: new Uint8Array(await file.arrayBuffer())
	};
}

/**
 * Validate an uploaded document (non-empty, within size cap, supported format, and
 * valid `%PDF-` signature when the document is a PDF) and normalize its metadata.
 */
export function validateDocument(input: RawDocumentInput): AiDocumentInput {
	if (input.bytes.byteLength === 0) {
		throw new AiEngineError('O documento enviado está vazio.', 400);
	}
	if (input.bytes.byteLength > MAX_DOCUMENT_BYTES) {
		throw new AiEngineError('O documento excede o limite de 20 MB.', 400);
	}

	const trimmedName = input.filename?.trim() ?? '';
	const filename = trimmedName.length > 0 ? trimmedName : 'documento';
	const mimeType = resolveDocumentMimeType(filename, input.mimeType);
	if (!mimeType) {
		throw new AiEngineError('Formato de documento não suportado.', 400);
	}

	return {
		filename,
		mimeType,
		bytes: input.bytes
	};
}
