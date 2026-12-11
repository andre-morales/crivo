<script lang="ts">
	import {
		ASSET_CLASS_LABELS,
		type AssetTypeSummary,
		formatIndexerRate,
		RF_TYPE_SHORT_LABELS
	} from '#lib/finance/labels';

	const { asset }: { asset: AssetTypeSummary } = $props();
</script>

<div class="badges badges--nowrap">
	{#if asset.assetClass === 'RENDA_FIXA'}
		{#if asset.rfType}
			<span class="badge">{RF_TYPE_SHORT_LABELS[asset.rfType]}</span>
		{/if}
		{#if asset.indexer && asset.rate}
			<span class="badge badge--accent">
				{formatIndexerRate(asset.indexer, asset.rate)}
			</span>
		{/if}
	{:else}
		<span class="badge">{ASSET_CLASS_LABELS[asset.assetClass]}</span>
	{/if}
</div>
