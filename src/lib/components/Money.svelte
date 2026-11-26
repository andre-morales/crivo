<script lang="ts">
	import { decimalSign, formatBRL } from '#lib/finance/decimal';

	const {
		value,
		signed = false,
		prefix = '',
		fallback = '—'
	}: {
		value: string | null | undefined;
		signed?: boolean;
		prefix?: string;
		fallback?: string;
	} = $props();

	const isEmpty = $derived(value === null || value === undefined || value.trim() === '');
	const sign = $derived(!signed || isEmpty ? 0 : decimalSign(value));
	const text = $derived(isEmpty ? fallback : `${prefix}${formatBRL(value!)}`);
</script>

<span class="num" class:positive={sign > 0} class:negative={sign < 0} class:muted={isEmpty}>
	{text}
</span>
