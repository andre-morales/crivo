/**
 * Svelte 5 reactive disclosure controller for collapsible cards and inline panels.
 */

interface DisclosureOptions {
	lockedOpen?: () => boolean;
	autoOpen?: () => unknown;
}

export interface Disclosure {
	readonly isOpen: boolean;
	readonly canClose: boolean;
	close: () => void;
	toggle: () => void;
}

/**
 * Create a reactive disclosure state controller supporting locked-open states
 * and dismissible auto-open signals (such as form validation errors).
 */
export function createDisclosure(options: DisclosureOptions = {}): Disclosure {
	let manualOpen = $state(false);
	let dismissedSignal = $state<unknown>(undefined);

	const isLocked = $derived(Boolean(options.lockedOpen?.()));
	const autoSignal = $derived(options.autoOpen?.());
	const isAutoOpen = $derived(Boolean(autoSignal) && autoSignal !== dismissedSignal);
	const isOpen = $derived(isLocked || manualOpen || isAutoOpen);
	const canClose = $derived(!isLocked);

	/**
	 * Close the panel and remember the current auto-open signal as dismissed.
	 */
	function close(): void {
		if (isLocked) {
			return;
		}
		manualOpen = false;
		dismissedSignal = autoSignal;
	}

	/**
	 * Toggle the panel open or closed while respecting locked-open constraints.
	 */
	function toggle(): void {
		if (isOpen) {
			close();
			return;
		}
		manualOpen = true;
		dismissedSignal = undefined;
	}

	return {
		get isOpen() {
			return isOpen;
		},
		get canClose() {
			return canClose;
		},
		close,
		toggle
	};
}
