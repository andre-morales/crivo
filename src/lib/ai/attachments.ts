/**
 * Shared client- and server-safe document attachment limits, supported MIME types,
 * and file-extension resolution helpers for AI uploads.
 */

/**
 * Maximum allowed document attachment size in bytes (20 MB), enforced on both client and server.
 */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/**
 * Maximum number of document attachments accepted in a single AI request.
 */
export const MAX_DOCUMENT_COUNT = 5;

const EXTENSION_TO_MIME: Readonly<Record<string, string>> = {
	'.pdf': 'application/pdf',
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'.doc': 'application/msword',
	'.odt': 'application/vnd.oasis.opendocument.text',
	'.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'.xls': 'application/vnd.ms-excel',
	'.ods': 'application/vnd.oasis.opendocument.spreadsheet',
	'.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	'.ppt': 'application/vnd.ms-powerpoint',
	'.odp': 'application/vnd.oasis.opendocument.presentation',
	'.csv': 'text/csv',
	'.txt': 'text/plain',
	'.md': 'text/markdown',
	'.html': 'text/html',
	'.htm': 'text/html',
	'.xml': 'text/xml',
	'.rtf': 'text/rtf',
	'.json': 'application/json',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp'
};

const MIME_ALIASES: Readonly<Record<string, string>> = {
	'application/rtf': 'text/rtf',
	'application/xml': 'text/xml',
	'text/md': 'text/markdown',
	'text/x-markdown': 'text/markdown',
	'image/jpg': 'image/jpeg'
};

const SUPPORTED_MIME_TYPES = new Set<string>(Object.values(EXTENSION_TO_MIME));

/**
 * HTML `accept` attribute value listing all supported document extensions.
 */
export const SUPPORTED_DOCUMENT_ACCEPT = Object.keys(EXTENSION_TO_MIME).join(',');

interface ClientDocumentFileLike {
	name: string;
	type: string;
	size: number;
}

/**
 * Validate a batch of newly selected browser files against count, MIME/extension, non-empty,
 * and 20 MB per-file limits, returning a pt-BR error message or `null` when valid.
 */
export function validateStagedDocuments(
	existingCount: number,
	incoming: readonly ClientDocumentFileLike[]
): string | null {
	if (existingCount + incoming.length > MAX_DOCUMENT_COUNT) {
		return `Máximo de ${MAX_DOCUMENT_COUNT} documentos por envio.`;
	}

	for (const file of incoming) {
		if (!resolveDocumentMimeType(file.name, file.type)) {
			return `Formato de documento não suportado: ${file.name}.`;
		}
		if (file.size === 0) {
			return `O documento enviado está vazio: ${file.name}.`;
		}
		if (file.size > MAX_DOCUMENT_BYTES) {
			return `O documento excede o limite de 20 MB: ${file.name}.`;
		}
	}

	return null;
}

/**
 * Resolve a canonical supported MIME type from a browser-declared MIME type and/or filename
 * extension, returning `null` when the file format is not supported.
 */
export function resolveDocumentMimeType(
	filename: string,
	declaredMimeType?: string | null
): string | null {
	const normalizedDeclared = normalizeMimeType(declaredMimeType);
	if (normalizedDeclared) {
		const canonical = MIME_ALIASES[normalizedDeclared] ?? normalizedDeclared;
		if (SUPPORTED_MIME_TYPES.has(canonical)) {
			return canonical;
		}
	}

	const extension = extractFileExtension(filename);
	if (extension && extension in EXTENSION_TO_MIME) {
		return EXTENSION_TO_MIME[extension];
	}

	return null;
}

/**
 * Strip optional MIME parameters (such as `; charset=utf-8`) and lowercase the media type.
 */
function normalizeMimeType(raw?: string | null): string | null {
	if (!raw) {
		return null;
	}
	const base = raw.split(';', 1)[0]?.trim().toLowerCase() ?? '';
	return base.length > 0 ? base : null;
}

/**
 * Extract the lowercased trailing file extension (including the leading dot), or `null`.
 */
function extractFileExtension(filename: string): string | null {
	const trimmed = filename.trim().toLowerCase();
	const dotIndex = trimmed.lastIndexOf('.');
	if (dotIndex <= 0 || dotIndex === trimmed.length - 1) {
		return null;
	}
	return trimmed.slice(dotIndex);
}
