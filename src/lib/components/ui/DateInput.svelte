<script lang="ts">
	import { on } from 'svelte/events';
	import { brDateToIso, type IsoDate, isoToBrDate, parseIsoDate } from '#lib/utils/date';

	const {
		name,
		value = '',
		required = false,
		disabled = false,
		placeholder = 'DD/MM/AAAA',
		size = 'md',
		onChange
	}: {
		name?: string;
		value?: string;
		required?: boolean;
		disabled?: boolean;
		placeholder?: string;
		size?: 'lg' | 'md' | 'sm';
		onChange?: (iso: string) => void;
	} = $props();

	/**
	 * Convert an ISO date string to DD/MM/AAAA if valid, otherwise empty string.
	 */
	function safeIsoToBr(iso: string): string {
		if (!iso) return '';
		try {
			return isoToBrDate(iso as IsoDate);
		} catch {
			return '';
		}
	}

	/**
	 * Format user-typed input into DD/MM/AAAA, also accepting pasted YYYY-MM-DD strings.
	 */
	function formatTypedDate(raw: string): string {
		const trimmed = raw.trim();
		if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
			try {
				return isoToBrDate(trimmed as IsoDate);
			} catch {
				return raw;
			}
		}

		const digits = raw.replace(/\D/g, '').slice(0, 8);
		if (digits.length <= 2) return digits;
		if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
		return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
	}

	/**
	 * Parse a DD/MM/AAAA (or YYYY-MM-DD) display string into ISO YYYY-MM-DD, or '' if invalid/empty.
	 */
	function parseDisplayToIso(text: string): string {
		const trimmed = text.trim();
		if (!trimmed) return '';
		try {
			if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
				parseIsoDate(trimmed);
				return trimmed;
			}
			return brDateToIso(trimmed);
		} catch {
			return '';
		}
	}

	let displayValue = $derived(safeIsoToBr(value));
	const isoValue = $derived(parseDisplayToIso(displayValue));
	let textEl = $state<HTMLInputElement | null>(null);
	let pickerEl = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (!textEl) return;
		const trimmed = displayValue.trim();
		if (trimmed.length > 0 && !isoValue) {
			textEl.setCustomValidity('Informe uma data válida no formato DD/MM/AAAA.');
		} else {
			textEl.setCustomValidity('');
		}
	});

	$effect(() => {
		const form = textEl?.form;
		if (!form) return;
		const handleReset = () => {
			displayValue = safeIsoToBr(value);
		};
		return on(form, 'reset', handleReset);
	});

	/**
	 * Handle typing/pasting in the visible DD/MM/AAAA input.
	 */
	function handleTextInput(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const nextDisplay = formatTypedDate(input.value);
		displayValue = nextDisplay;
		onChange?.(parseDisplayToIso(nextDisplay));
	}

	/**
	 * Open the native calendar popup when clicking the calendar icon button.
	 */
	function openCalendarPicker() {
		if (!pickerEl) return;
		if (typeof pickerEl.showPicker === 'function') {
			pickerEl.showPicker();
		} else {
			pickerEl.focus();
			pickerEl.click();
		}
	}

	/**
	 * Sync a date selected in the native calendar popup back into DD/MM/AAAA display format.
	 */
	function handlePickerChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const nextDisplay = safeIsoToBr(input.value);
		displayValue = nextDisplay;
		onChange?.(parseDisplayToIso(nextDisplay));
	}
</script>

<span class="wrap">
	{#if name}
		<input type="hidden" {name} value={isoValue} />
	{/if}
	<input
		bind:this={textEl}
		class={['input num text', { 'input--lg': size === 'lg', 'input--sm': size === 'sm' }]}
		type="text"
		inputmode="numeric"
		maxlength="10"
		autocomplete="off"
		{placeholder}
		{required}
		{disabled}
		value={displayValue}
		oninput={handleTextInput}
	/>
	<button
		type="button"
		class="trigger"
		title="Selecionar no calendário"
		{disabled}
		onclick={openCalendarPicker}
	>
		<svg viewBox="0 0 16 16" width="15" height="15">
			<path
				fill="currentColor"
				d="M4.5 1a.5.5 0 0 1 .5.5V2h6v-.5a.5.5 0 0 1 1 0V2h1a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 3 2h1v-.5a.5.5 0 0 1 .5-.5M3 5.5v7a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-7z"
			/>
		</svg>
	</button>
	<input
		bind:this={pickerEl}
		class="picker"
		type="date"
		tabindex="-1"
		value={isoValue}
		onchange={handlePickerChange}
	/>
</span>

<style lang="scss">
	@use 'tokens' as *;

	.wrap {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
	}

	.text {
		width: 100%;
		padding-right: 2.15rem;
	}

	.trigger {
		position: absolute;
		right: 0.35rem;
		top: 50%;
		transform: translateY(-50%);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: none;
		border-radius: 4px;
		background: transparent;
		color: $text-muted;
		cursor: pointer;

		&:hover {
			background: $surface-muted;
			color: $text;
		}
	}

	.picker {
		position: absolute;
		width: 0;
		height: 0;
		opacity: 0;
		pointer-events: none;
	}
</style>
