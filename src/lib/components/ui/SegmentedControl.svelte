<script lang="ts" generics="T extends string">
	interface Props {
		options: ReadonlyArray<{ value: T; label: string }>;
		value: T;
		size?: 'lg' | 'md' | 'sm';
		onChange: (next: T) => void;
	}

	const { options, value, size = 'md', onChange }: Props = $props();
</script>

<div class={['segmented', { lg: size === 'lg', sm: size === 'sm' }]}>
	{#each options as opt (opt.value)}
		<button
			type="button"
			class={['option', { active: value === opt.value }]}
			onclick={() => {
				onChange(opt.value);
			}}
		>
			{opt.label}
		</button>
	{/each}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.segmented {
		display: inline-flex;
		align-items: stretch;
		max-width: 100%;
		height: $control-h-md;
		padding: 2px;
		gap: 2px;
		border: 1px solid $tonal;
		border-radius: 7px;
		background: $surface;

		&.lg {
			height: $control-h-lg;
			padding: 3px;
			border-radius: 8px;
			gap: 3px;

			.option {
				padding: 0 0.85rem;
				border-radius: 6px;
				font-size: 0.88rem;
			}
		}

		&.sm {
			height: $control-h-sm;
			padding: 2px;
			border-radius: 6px;
			gap: 2px;

			.option {
				padding: 0 0.6rem;
				border-radius: 4px;
				font-size: 0.8rem;
			}
		}
	}

	.option {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		padding: 0 0.7rem;
		border: none;
		border-radius: 5px;
		font-size: 0.84rem;
		font-weight: 600;
		line-height: 1;
		white-space: nowrap;
		background: transparent;
		color: $text-muted;
		cursor: pointer;
		transition:
			background-color 0.12s ease 1ms,
			color 0.12s ease 1ms;

		&:hover {
			color: $accent;
		}

		&.active {
			background: $tonal-soft;
			color: $text;
		}
	}
</style>
