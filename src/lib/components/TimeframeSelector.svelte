<script lang="ts">
	import { type Timeframe, TIMEFRAME_OPTIONS } from '#lib/utils/performance-chart';

	interface Props {
		value: Timeframe;
		onChange: (next: Timeframe) => void;
	}

	const { value, onChange }: Props = $props();
</script>

<div class="pill-group chart-card__tf-pills">
	{#each TIMEFRAME_OPTIONS as opt (opt.id)}
		<button
			type="button"
			class="pill pill--sm"
			class:pill--active={value === opt.id}
			onclick={() => {
				onChange(opt.id);
			}}
		>
			{opt.label}
		</button>
	{/each}
</div>
