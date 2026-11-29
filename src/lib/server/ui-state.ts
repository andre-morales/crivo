/**
 * Server-side SQLite persistence driver for transient UI state.
 */
import { and, eq } from 'drizzle-orm';
import type { UserDb } from '#lib/server/db';
import { uiState } from '#lib/server/db/schema';
import { UI_STATE_SCHEMAS, type UiStateKey, type UiStateValue } from '#lib/utils/ui-state';

export type SetUiStateResult<K extends UiStateKey> =
	{ ok: true; value: UiStateValue<K> } | { ok: false; error: string };

/**
 * Load a validated UI state value from SQLite, falling back to its default if absent or corrupt.
 */
export function getUiState<K extends UiStateKey>(ctx: UserDb, key: K): UiStateValue<K> {
	const entry = UI_STATE_SCHEMAS[key];
	const row = ctx.db
		.select()
		.from(uiState)
		.where(and(eq(uiState.userId, ctx.userId), eq(uiState.key, key)))
		.get();
	if (!row) {
		return structuredClone(entry.defaultValue) as UiStateValue<K>;
	}

	try {
		const parsedJson: unknown = JSON.parse(row.value);
		const validated = entry.schema.safeParse(parsedJson);
		if (validated.success) {
			return validated.data as UiStateValue<K>;
		}
	} catch {
		// Fall back to default when stored JSON is malformed
	}

	return structuredClone(entry.defaultValue) as UiStateValue<K>;
}

/**
 * Validate and upsert a UI state value into SQLite.
 */
export function setUiState<K extends UiStateKey>(
	ctx: UserDb,
	key: K,
	rawValue: unknown
): SetUiStateResult<K> {
	const entry = UI_STATE_SCHEMAS[key];
	const validated = entry.schema.safeParse(rawValue);
	if (!validated.success) {
		return { ok: false, error: 'Valor inválido para estado de interface.' };
	}

	const serialized = JSON.stringify(validated.data);
	ctx.db
		.insert(uiState)
		.values({ userId: ctx.userId, key, value: serialized })
		.onConflictDoUpdate({
			target: [uiState.userId, uiState.key],
			set: {
				value: serialized
			}
		})
		.run();

	return { ok: true, value: validated.data as UiStateValue<K> };
}
