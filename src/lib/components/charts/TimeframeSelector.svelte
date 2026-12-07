<script lang="ts">
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { type Timeframe, TIMEFRAME_OPTIONS } from '#lib/utils/performance-chart';

	interface Props {
		value: Timeframe;
		onChange: (next: Timeframe) => void;
		size?: 'lg' | 'md' | 'sm';
	}

	const { value, onChange, size = 'md' }: Props = $props();
</script>

<SegmentedControl options={TIMEFRAME_OPTIONS} {value} {size} {onChange} />
