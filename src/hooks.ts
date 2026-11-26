/**
 * SvelteKit transport hooks for lossless Decimal serialization across server-client boundaries.
 */
import type { Transport } from '@sveltejs/kit/hooks';
import Decimal from 'decimal.js';
import { d } from '#lib/finance/decimal';

export const transport = {
	Decimal: {
		encode: (value: unknown): false | string => value instanceof Decimal && value.toFixed(),
		decode: (data: string): Decimal => d(data)
	}
} satisfies Transport;
