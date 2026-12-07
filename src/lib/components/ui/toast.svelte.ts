/**
 * Svelte 5 reactive toast controller and root-layout context helpers.
 */
import { createContext } from 'svelte';
import { resolveToastDurationMs, type ToastPayload, type ToastVariant } from '#lib/utils/toast';

export interface ActiveToast {
	readonly id: number;
	readonly variant: ToastVariant;
	readonly message: string;
	readonly durationMs: number;
}

export interface ToastController {
	readonly current: ActiveToast | null;
	show: (payload: ToastPayload) => number;
	success: (message: string) => number;
	error: (message: string) => number;
	warning: (message: string) => number;
	info: (message: string) => number;
	dismiss: (id?: number) => void;
	pause: () => void;
	resume: () => void;
	destroy: () => void;
}

/**
 * Create a single-slot replace-in-place toast controller with hover/focus pause support.
 */
export function createToastController(): ToastController {
	let current = $state<ActiveToast | null>(null);
	let nextId = 0;
	let timerId: ReturnType<typeof setTimeout> | null = null;
	let remainingMs = 0;
	let timerStartedAt = 0;
	let paused = false;

	function scheduleDismiss(id: number, delayMs: number): void {
		clearTimer();
		timerStartedAt = Date.now();
		timerId = setTimeout(() => {
			timerId = null;
			if (current?.id === id) {
				current = null;
				remainingMs = 0;
				paused = false;
			}
		}, delayMs);
	}

	/**
	 * Clear the active toast and cancel its countdown timer. When `id` is provided
	 * (for example from a card's dismiss button or `resume()`), stale calls from
	 * a replaced toast are ignored so newer notifications cannot be closed by mistake.
	 */
	function dismiss(id?: number): void {
		if (!current) {
			return;
		}
		if (id !== undefined && current.id !== id) {
			return;
		}
		clearTimer();
		remainingMs = 0;
		timerStartedAt = 0;
		paused = false;
		current = null;
	}

	/**
	 * Replace any active toast in place with a trimmed message, fresh countdown timer,
	 * and monotonically increasing `id` (returning `0` for blank messages). The unique `id`
	 * lets callers target a specific toast with `dismiss(id)` without affecting newer toasts.
	 */
	function show(payload: ToastPayload): number {
		const message = payload.message.trim();
		if (message.length === 0) {
			return 0;
		}

		clearTimer();
		nextId += 1;
		const id = nextId;
		const durationMs = resolveToastDurationMs(payload);

		paused = false;
		remainingMs = durationMs;
		current = {
			id,
			variant: payload.variant,
			message,
			durationMs
		};
		scheduleDismiss(id, durationMs);
		return id;
	}

	function pause(): void {
		if (!current || paused) {
			return;
		}
		const elapsed = Date.now() - timerStartedAt;
		remainingMs = Math.max(0, remainingMs - elapsed);
		clearTimer();
		paused = true;
	}

	function resume(): void {
		if (!current || !paused) {
			return;
		}
		paused = false;
		if (remainingMs <= 0) {
			dismiss(current.id);
			return;
		}
		scheduleDismiss(current.id, remainingMs);
	}

	function destroy(): void {
		clearTimer();
		remainingMs = 0;
		timerStartedAt = 0;
		paused = false;
	}

	function clearTimer(): void {
		clearTimeout(timerId!);
	}

	return {
		get current() {
			return current;
		},
		show,
		success: (message: string) => show({ variant: 'success', message }),
		error: (message: string) => show({ variant: 'error', message }),
		warning: (message: string) => show({ variant: 'warning', message }),
		info: (message: string) => show({ variant: 'info', message }),
		dismiss,
		pause,
		resume,
		destroy
	};
}

export const [getToastContext, setToastContext] = createContext<ToastController>();
