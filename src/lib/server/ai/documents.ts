/**
 * Server-side validation and MIME-type normalization for uploaded AI documents.
 */
import {
	MAX_DOCUMENT_BYTES,
	MAX_DOCUMENT_COUNT,
	resolveDocumentMimeType
} from '#lib/ai/attachments';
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
 * Read multipart `File` uploads into `RawDocumentInput[]` ready for validation.
 */
export async function filesToRawDocuments(files: readonly File[]): Promise<RawDocumentInput[]> {
	return Promise.all(files.map(fileToRawDocument));
}

/**
 * Validate a batch of uploaded documents (count limit, non-empty, within size cap, and supported
 * MIME/extension) and normalize their metadata.
 */
export function validateDocuments(inputs: readonly RawDocumentInput[]): AiDocumentInput[] {
	if (inputs.length > MAX_DOCUMENT_COUNT) {
		throw new AiEngineError(`Máximo de ${MAX_DOCUMENT_COUNT} documentos por envio.`, 400);
	}
	return inputs.map(validateDocument);
}

/**
 * Read a single multipart `File` upload into a `RawDocumentInput`.
 */
async function fileToRawDocument(file: File): Promise<RawDocumentInput> {
	return {
		filename: file.name || 'documento',
		mimeType: file.type || null,
		bytes: new Uint8Array(await file.arrayBuffer())
	};
}

/**
 * Validate a single uploaded document (non-empty, within 20 MB cap, and supported format)
 * and normalize its metadata.
 */
function validateDocument(input: RawDocumentInput): AiDocumentInput {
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
