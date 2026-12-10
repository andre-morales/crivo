/**
 * Server-side SQLite persistence for hard user preferences.
 */
import { eq, sql } from 'drizzle-orm';
import type { UserDb } from '#lib/server/db';
import { preferences } from '#lib/server/db/schema';

export interface GeminiPreferences {
	apiKey: string;
	model: string;
}

/**
 * Load Gemini preferences for the authenticated user.
 */
export function getGeminiPreferences(ctx: UserDb): GeminiPreferences {
	const row = ctx.db
		.select({
			geminiApiKey: preferences.geminiApiKey,
			geminiModel: preferences.geminiModel
		})
		.from(preferences)
		.where(eq(preferences.userId, ctx.userId))
		.get();

	return {
		apiKey: row?.geminiApiKey ?? '',
		model: row?.geminiModel ?? ''
	};
}

/**
 * Upsert Gemini API key and selected model into the user's preferences row.
 */
export function saveGeminiPreferences(ctx: UserDb, input: GeminiPreferences): void {
	const geminiApiKey = input.apiKey.trim() || null;
	const geminiModel = input.model.trim() || null;

	ctx.db
		.insert(preferences)
		.values({
			userId: ctx.userId,
			geminiApiKey,
			geminiModel
		})
		.onConflictDoUpdate({
			target: preferences.userId,
			set: {
				geminiApiKey,
				geminiModel,
				updatedAt: sql`CURRENT_TIMESTAMP`
			}
		})
		.run();
}
