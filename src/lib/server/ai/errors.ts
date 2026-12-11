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
