/**
 * Provider-agnostic AI engine entry point delegating execution to the active provider driver.
 */
import type { z } from 'zod';
import type {
	AiChatParams,
	AiChatResult,
	AiProviderStatus,
	AiStructuredParams
} from '#lib/server/ai/driver';
import { createGeminiDriver, getGeminiStatus } from '#lib/server/ai/drivers/gemini/driver';
import type { UserDb } from '#lib/server/db';

/**
 * Read configuration readiness and active model identifier for the user's AI provider.
 */
export function getAiStatus(ctx: UserDb): AiProviderStatus {
	return getGeminiStatus(ctx);
}

/**
 * Execute a conversational turn through the user's configured AI provider driver.
 */
export async function runAiChat(ctx: UserDb, params: AiChatParams): Promise<AiChatResult> {
	const driver = createGeminiDriver(ctx);
	return driver.runChat(params);
}

/**
 * Execute a single-shot Structured Output extraction through the user's configured AI driver.
 */
export async function runAiStructured<TSchema extends z.ZodType>(
	ctx: UserDb,
	params: AiStructuredParams<TSchema>
): Promise<z.output<TSchema>> {
	const driver = createGeminiDriver(ctx);
	return driver.runStructured(params);
}
