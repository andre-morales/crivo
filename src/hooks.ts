/**
 * SvelteKit transport hooks for lossless Decimal serialization across server-client boundaries.
 */
import type { Transport } from '@sveltejs/kit/hooks';
import { decimalTransport } from '#lib/utils/decimal';

export const transport = {
	Decimal: decimalTransport
} satisfies Transport;
