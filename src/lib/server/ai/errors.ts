/**
 * Typed error raised by the AI engine with a user-facing pt-BR message and HTTP status code.
 */
export class AiEngineError extends Error {
	public readonly status: number;

	public constructor(message: string, status = 500) {
		super(message);
		this.name = 'AiEngineError';
		this.status = status;
	}
}

/**
 * Convert an unknown AI route error into a structured JSON error `Response`,
 * preserving `AiEngineError` messages and HTTP status codes.
 */
export function aiErrorResponse(
	err: unknown,
	fallbackMessage: string,
	fallbackStatus = 500
): Response {
	if (err instanceof AiEngineError) {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	return Response.json({ ok: false, error: fallbackMessage }, { status: fallbackStatus });
}
