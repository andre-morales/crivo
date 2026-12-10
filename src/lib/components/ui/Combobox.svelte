<script lang="ts" module>
	export interface ComboboxOption {
		value: string;
		label: string;
		description?: string;
	}
</script>

<script lang="ts">
	import { ChevronDown, ChevronUp } from '@lucide/svelte';

	interface Props {
		options: readonly ComboboxOption[];
		value?: string;
		id?: string;
		name?: string;
		placeholder?: string;
		disabled?: boolean;
		emptyMessage?: string;
		onChange?: (value: string) => void;
	}

	const {
		options,
		value = '',
		id,
		name,
		placeholder = 'Selecione ou digite...',
		disabled = false,
		emptyMessage = 'Nenhuma opção encontrada.',
		onChange
	}: Props = $props();

	let currentValue = $derived(value);
	let open = $state(false);
	let showAll = $state(false);
	let highlightedIndex = $state(-1);
	let rootEl = $state<HTMLDivElement | null>(null);

	const filteredOptions = $derived.by(() => {
		if (showAll) {
			return options;
		}
		const query = currentValue.trim().toLowerCase();
		if (!query) {
			return options;
		}
		return options.filter(
			(opt) => opt.value.toLowerCase().includes(query) || opt.label.toLowerCase().includes(query)
		);
	});

	function openMenu(all = false) {
		if (disabled) return;
		showAll = all;
		open = true;
		highlightedIndex = filteredOptions.length > 0 ? 0 : -1;
	}

	function closeMenu() {
		open = false;
		showAll = false;
		highlightedIndex = -1;
	}

	function selectOption(opt: ComboboxOption) {
		currentValue = opt.value;
		onChange?.(opt.value);
		closeMenu();
	}

	function handleInput() {
		onChange?.(currentValue);
		showAll = false;
		if (!open) {
			open = true;
		}
		highlightedIndex = filteredOptions.length > 0 ? 0 : -1;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (disabled) return;

		const key = event.key;
		if (key === 'Escape' && open) {
			event.preventDefault();
			closeMenu();
		} else if (
			key === 'Enter' &&
			open &&
			highlightedIndex >= 0 &&
			highlightedIndex < filteredOptions.length
		) {
			event.preventDefault();
			selectOption(filteredOptions[highlightedIndex]);
		}
		
		if (key === 'ArrowDown') {
			event.preventDefault();
			if (!open) {
				openMenu(true);
				return;
			}
			if (filteredOptions.length > 0) {
				highlightedIndex = (highlightedIndex + 1) % filteredOptions.length;
			}
		} else if (key === 'ArrowUp') {
			event.preventDefault();
			if (!open) {
				openMenu(true);
				return;
			}
			if (filteredOptions.length > 0) {
				highlightedIndex =
					highlightedIndex <= 0 ? filteredOptions.length - 1 : highlightedIndex - 1;
			}
		} 
	}

	function handleWindowPointerDown(event: PointerEvent) {
		if (!open || !rootEl) return;
		if (event.target instanceof Node && !rootEl.contains(event.target)) {
			closeMenu();
		}
	}
</script>

<svelte:window onpointerdown={handleWindowPointerDown} />

<div class="combobox" bind:this={rootEl}>
	<div class="control">
		<input
			{id}
			{name}
			type="text"
			class="input"
			autocomplete="off"
			{placeholder}
			{disabled}
			bind:value={currentValue}
			onfocus={() => {
				openMenu(true);
			}}
			oninput={handleInput}
			onkeydown={handleKeydown}
		/>
		<button
			type="button"
			class="toggle"
			tabindex={-1}
			{disabled}
			onclick={() => {
				if (open) {
					closeMenu();
				} else {
					openMenu(true);
				}
			}}
		>
			{#if open}
				<ChevronUp size={16} />	
			{:else}
				<ChevronDown size={16} />	
			{/if}
		</button>
	</div>

	{#if open}
		<div class="menu">
			{#if filteredOptions.length === 0}
				<div class="empty muted">{emptyMessage}</div>
			{:else}
				{#each filteredOptions as option, idx (option.value)}
					<button
						type="button"
						class={[
							'option',
							{ active: idx === highlightedIndex, selected: option.value === currentValue }
						]}
						onpointerenter={() => (highlightedIndex = idx)}
						onmousedown={(e) => {
							e.preventDefault();
							selectOption(option);
						}}
					>
						<span>{option.label}</span>
						<span class="value">{option.value}</span>
					</button>
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style lang="scss">
	@use 'tokens' as *;

	.combobox {
		position: relative;
		width: 100%;

		.control {
			position: relative;
			display: flex;
			align-items: center;

			.input {
				width: 100%;
				padding-right: 2.1rem;
			}
		}

		.toggle {
			position: absolute;
			right: 0.25rem;
			top: 50%;
			transform: translateY(-50%);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			width: 28px;
			height: 28px;
			border: none;
			border-radius: 4px;
			background: transparent;
			color: $text-muted;
			cursor: pointer;

			&:hover:not(:disabled) {
				background: $surface-muted;
				color: $text;
			}

			&:disabled {
				opacity: 0.5;
				cursor: not-allowed;
			}
		}

		.menu {
			position: absolute;
			left: 0;
			right: 0;
			top: calc(100% + 4px);
			z-index: 1;
			max-height: 280px;
			overflow-y: auto;
			background: $surface;
			border: 1px solid $border;
			border-radius: $card-radius;
			padding: 0.3rem;
			display: flex;
			flex-direction: column;
			gap: 0.15rem;
		}

		.option {
			display: flex;
			flex-direction: column;
			align-items: flex-start;
			gap: 0.1rem;
			width: 100%;
			padding: 0.45rem 0.6rem;
			border: none;
			border-radius: 6px;
			background: transparent;
			cursor: pointer;
			color: $text;

			&:hover,
			&.active {
				background: $surface-muted;
			}

			&.selected {
				background: $accent-soft;
				color: $accent;
			}

			.value {
				font-size: 0.9em;
				color: $text-muted;
				font-family: $font-mono;
			}
		}

		.empty {
			padding: 0.6rem 0.75rem;
		}
	}
</style>
