<script lang="ts">
	import type Decimal from 'decimal.js';
	import { decimalSign, formatPercent } from '#lib/finance/decimal';

	const {
		value,
		decimals = 2,
		signed = false,
		suffix = '',
		fallback = '—'
	}: {
		value: Decimal | null | undefined;
		decimals?: number;
		signed?: boolean;
		suffix?: string;
		fallback?: string;
	} = $props();

	const isEmpty = $derived(value === null || value === undefined);
	const sign = $derived(!signed || isEmpty ? 0 : decimalSign(value));
	const text = $derived(isEmpty ? fallback : `${formatPercent(value!, decimals)}${suffix}`);
</script>

<span class="num" class:positive={sign > 0} class:negative={sign < 0} class:muted={isEmpty}>
	{text}
</span>
