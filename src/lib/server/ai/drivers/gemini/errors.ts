/**
 * Gemini SDK error classification and pt-BR translation helpers.
 */
import { ApiError } from '@google/genai';
import { AiEngineError } from '#lib/server/ai/errors';

const SESSION_EXPIRED_MESSAGE_PATTERN =
	/previous_interaction_id|interaction.*(not found|expired|invalid|mismatch|unknown)/i;

/**
 * Return true only when an error from a chained interaction indicates an expired or missing
 * `previous_interaction_id`, avoiding blind retries on unrelated 400 payload/file errors.
 */
export function isGeminiSessionExpiredError(err: unknown): boolean {
	const status = extractErrorStatus(err);
	const code = extractErrorCode(err);
	if (status === 404 || code === 'not_found' || code === 'NOT_FOUND') {
		return true;
	}
	if (status === 400) {
		return SESSION_EXPIRED_MESSAGE_PATTERN.test(extractErrorMessage(err));
	}
	return false;
}

/**
 * Translate SDK and HTTP errors from Gemini into concise pt-BR `AiEngineError` instances.
 */
export function mapGeminiError(err: unknown): AiEngineError {
	const status = extractErrorStatus(err);

	if (status === 401 || status === 403) {
		return new AiEngineError(
			'Chave de API do Gemini inválida ou sem permissão. Verifique em Configurações.',
			400
		);
	}
	if (status === 404) {
		return new AiEngineError(
			'Modelo Gemini não encontrado. Atualize o modelo selecionado em Configurações.',
			400
		);
	}
	if (status === 429) {
		return new AiEngineError('Limite de requisições do modelo atingido.', 429);
	}
	if (status === 400) {
		return new AiEngineError(
			'Requisição rejeitada pelo servidor de IA. Verifique o modelo e a chave em Configurações.',
			400
		);
	}
	if (status === 503) {
		return new AiEngineError('Modelo muito requisitado no momento. Tente novamente em breve', 503);
	}

	return new AiEngineError('Não foi possível se comunicar com o Gemini.', 502);
}

/**
 * Extract an HTTP status code from a Gemini `ApiError`, Interactions `APIError`, or error-like object.
 */
function extractErrorStatus(err: unknown): number | null {
	if (err instanceof ApiError) {
		return err.status;
	}
	if (typeof err === 'object' && err !== null) {
		if ('status' in err && typeof err.status === 'number') {
			return err.status;
		}
		if ('statusCode' in err && typeof err.statusCode === 'number') {
			return err.statusCode;
		}
	}
	return null;
}

/**
 * Extract a structured error code from an Interactions `APIError` JSON body when present.
 */
function extractErrorCode(err: unknown): string | null {
	const body = extractStructuredErrorBody(err);
	if (!body) return null;
	if (typeof body.code === 'string') return body.code;
	if (typeof body.status === 'string') return body.status;
	return null;
}

/**
 * Extract a human-readable message string from an unknown thrown error or structured API body.
 */
function extractErrorMessage(err: unknown): string {
	const body = extractStructuredErrorBody(err);
	if (typeof body?.message === 'string' && body.message.length > 0) {
		return body.message;
	}
	if (err instanceof Error) {
		return err.message;
	}
	if (
		typeof err === 'object' &&
		err !== null &&
		'message' in err &&
		typeof err.message === 'string'
	) {
		return err.message;
	}
	return '';
}

/**
 * Unwrap the nested `error` object attached to Interactions SDK `APIError` responses.
 */
function extractStructuredErrorBody(err: unknown): Record<string, unknown> | null {
	if (typeof err !== 'object' || err === null || !('error' in err)) {
		return null;
	}
	const outer = err.error;
	if (typeof outer !== 'object' || outer === null) {
		return null;
	}
	const record = outer as Record<string, unknown>;
	if (typeof record.error === 'object' && record.error !== null) {
		return record.error as Record<string, unknown>;
	}
	return record;
}
