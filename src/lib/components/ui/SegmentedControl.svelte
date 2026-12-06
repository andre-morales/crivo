<script lang="ts" generics="T extends string">
	interface Props {
		options: ReadonlyArray<{ value: T; label: string }>;
		value: T;
		size?: 'lg' | 'md' | 'sm';
		onChange: (next: T) => void;
	}

	const { options, value, size = 'md', onChange }: Props = $props();
</script>

<div class="segmented" class:segmented--lg={size === 'lg'} class:segmented--sm={size === 'sm'}>
	{#each options as opt (opt.value)}
		<button
			type="button"
			class="segmented__btn"
			class:segmented__btn--active={value === opt.value}
			onclick={() => {
				onChange(opt.value);
			}}
		>
			{opt.label}
		</button>
	{/each}
</div>
