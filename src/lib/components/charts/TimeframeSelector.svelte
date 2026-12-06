<script lang="ts">
	import { type Timeframe, TIMEFRAME_OPTIONS } from '#lib/utils/performance-chart';

	interface Props {
		value: Timeframe;
		onChange: (next: Timeframe) => void;
		size?: 'lg' | 'md' | 'sm';
	}

	const { value, onChange, size = 'md' }: Props = $props();
</script>

<div class="pill-group chart-card__tf-pills">
	{#each TIMEFRAME_OPTIONS as opt (opt.id)}
		<button
			type="button"
			class="pill"
			class:pill--lg={size === 'lg'}
			class:pill--sm={size === 'sm'}
			class:pill--active={value === opt.id}
			onclick={() => {
				onChange(opt.id);
			}}
		>
			{opt.label}
		</button>
	{/each}
</div>
