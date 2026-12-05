/**
 * Shared UI state key registry, Zod schemas, and browser persistence helper.
 */
import { z } from 'zod';
import {
	type AvailableBenchmarkId,
	toAvailableBenchmarkId,
	toMarketBenchmarkId
} from '#lib/finance/benchmarks';
import type { MarketBenchmarkId } from '#lib/finance/interfaces';

export const ASSET_TABLE_COLUMNS = [
	'type',
	'holdingDays',
	'maturityDate',
	'remainingCostBasis',
	'currentValue',
	'marketValue',
	'totalReturn',
	'totalReturnPercent',
	'xirr',
	'portfolioShare',
	'brokerName'
] as const;

export type AssetTableColumn = (typeof ASSET_TABLE_COLUMNS)[number];

const ASSET_TABLE_SORT_KEYS = ['name', ...ASSET_TABLE_COLUMNS] as const;
const SORT_DIRECTIONS = ['asc', 'desc'] as const;

export const UI_STATE_SCHEMAS = {
	'assets.hiddenColumns': {
		schema: stringKeyListSchema(ASSET_TABLE_COLUMNS),
		defaultValue: [] as AssetTableColumn[]
	},
	'assets.sort': {
		schema: z.object({
			key: z.enum(ASSET_TABLE_SORT_KEYS),
			dir: z.enum(SORT_DIRECTIONS)
		}),
		defaultValue: { key: 'name' as const, dir: 'asc' as const }
	},
	'dashboard.marketBenchmarks': {
		schema: z
			.array(marketBenchmarkIdSchema())
			.max(20)
			.transform((items) => [...new Set(items)]),
		defaultValue: [
			toMarketBenchmarkId('^BVSP'),
			toMarketBenchmarkId('XFIX11.SA'),
			toMarketBenchmarkId('IVVB11.SA')
		] as MarketBenchmarkId[]
	},
	'compare.benchmarks': {
		schema: z
			.array(availableBenchmarkIdSchema())
			.max(30)
			.transform((items) => [...new Set(items)]),
		defaultValue: ['CDI', 'IPCA'] as AvailableBenchmarkId[]
	},
	'nav.railExpanded': {
		schema: z.boolean(),
		defaultValue: false
	}
} as const;

export type UiStateKey = keyof typeof UI_STATE_SCHEMAS;
export type UiStateValue<K extends UiStateKey> = z.output<(typeof UI_STATE_SCHEMAS)[K]['schema']>;

/**
 * Type guard verifying whether a runtime string is a registered UI state key.
 */
export function isUiStateKey(key: string): key is UiStateKey {
	return Object.hasOwn(UI_STATE_SCHEMAS, key);
}

/**
 * Persist a transient UI state value to the server SQLite store.
 */
export async function saveUiState<K extends UiStateKey>(
	key: K,
	value: UiStateValue<K>
): Promise<void> {
	try {
		await fetch('/api/ui-state', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key, value })
		});
	} catch {
		// Transient UI state; ignore network failure so interaction stays responsive
	}
}

/**
 * Validate and brand either a built-in BCB ID or market benchmark symbol, or attach a Zod issue.
 */
function availableBenchmarkIdSchema(): z.ZodType<AvailableBenchmarkId> {
	return z.string().transform((raw, ctx) => {
		try {
			return toAvailableBenchmarkId(raw);
		} catch {
			ctx.addIssue('Identificador de benchmark inválido.');
			return z.NEVER;
		}
	});
}

/**
 * Validate and brand a market benchmark symbol string, or attach a Zod issue.
 */
function marketBenchmarkIdSchema(): z.ZodType<MarketBenchmarkId> {
	return z.string().transform((raw, ctx) => {
		try {
			return toMarketBenchmarkId(raw);
		} catch {
			ctx.addIssue('Símbolo de benchmark inválido.');
			return z.NEVER;
		}
	});
}

/**
 * Build a Zod schema for a deduplicated list of allowed string keys, pruning stale entries.
 */
function stringKeyListSchema<const T extends readonly [string, ...string[]]>(allowed: T) {
	const allowedMap = new Map<string, T[number]>(allowed.map((key) => [key, key]));
	return z.array(z.string()).transform((items) => {
		const seen = new Set<T[number]>();
		for (const item of items) {
			const match = allowedMap.get(item);
			if (match !== undefined) {
				seen.add(match);
			}
		}
		return [...seen];
	});
}
