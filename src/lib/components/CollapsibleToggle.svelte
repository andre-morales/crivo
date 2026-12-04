<script lang="ts">
	import type { Disclosure } from '#lib/utils/disclosure.svelte';

	const {
		disclosure,
		closedLabel,
		openLabel,
		variant = 'primary'
	}: {
		disclosure: Disclosure;
		closedLabel: string;
		openLabel: string;
		variant?: 'primary' | 'secondary';
	} = $props();

	const isFilled = $derived(variant === 'primary' && !disclosure.isOpen);
</script>

{#if disclosure.canClose}
	<button
		type="button"
		class="btn"
		class:btn--filled={isFilled}
		class:btn--outlined={!isFilled}
		onclick={disclosure.toggle}
	>
		{disclosure.isOpen ? openLabel : closedLabel}
	</button>
{/if}
