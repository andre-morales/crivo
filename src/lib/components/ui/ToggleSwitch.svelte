<script lang="ts">
	interface Props {
		checked: boolean;
		label?: string;
		disabled?: boolean;
		name?: string;
		value?: string;
		onChange?: (checked: boolean) => void;
	}

	const { checked, label, disabled = false, name, value, onChange }: Props = $props();
</script>

<label class="switch-toggle">
	<input
		type="checkbox"
		{name}
		{value}
		{checked}
		{disabled}
		onchange={(event) => onChange?.(event.currentTarget.checked)}
	/>
	<span class="switch-track"></span>
	{#if label}
		<span>{label}</span>
	{/if}
</label>

<style lang="scss">
	@use 'tokens' as *;

	.switch-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.84rem;
		font-weight: 500;
		color: $text-muted;
		cursor: pointer;
	}

	.switch-toggle input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}

	.switch-track {
		position: relative;
		width: 2rem;
		height: 1.125rem;
		border-radius: 999px;
		background: $border;
		transition: background 0.15s ease;
		flex-shrink: 0;
	}

	.switch-track::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: calc(1.125rem - 4px);
		height: calc(1.125rem - 4px);
		border-radius: 50%;
		background: $surface;
		transition: transform 0.15s ease;
	}

	.switch-toggle input:checked + .switch-track {
		background: $accent;
	}

	.switch-toggle input:checked + .switch-track::after {
		transform: translateX(0.875rem);
	}

	.switch-toggle input:disabled + .switch-track {
		opacity: 0.6;
	}
</style>
