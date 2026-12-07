/**
 * Shared toast notification types, duration defaults, and Zod payload parser.
 */
import { z } from 'zod';

export const DEFAULT_TOAST_DURATION_MS = 4000;
export const ERROR_TOAST_DURATION_MS = 6000;

const toastPayloadSchema = z.object({
	variant: z.enum(['success', 'error', 'warning', 'info']),
	message: z.string().trim().min(1)
});

const formToastSchema = z.object({
	toast: toastPayloadSchema
});

export type ToastPayload = z.output<typeof toastPayloadSchema>;
export type ToastVariant = ToastPayload['variant'];

/**
 * Parse and validate an unknown value (such as a flash cookie) into a {@link ToastPayload}.
 */
export function parseToastPayload(value: unknown): ToastPayload | null {
	const result = toastPayloadSchema.safeParse(value);
	return result.success ? result.data : null;
}

/**
 * Parse a namespaced `{ toast }` payload (if any) from a SvelteKit `page.form` result object.
 */
export function parseFormToast(form: unknown): ToastPayload | null {
	const result = formToastSchema.safeParse(form);
	return result.success ? result.data.toast : null;
}

/**
 * Resolve the auto-dismiss duration for a toast payload in milliseconds.
 */
export function resolveToastDurationMs(payload: ToastPayload): number {
	return payload.variant === 'error' ? ERROR_TOAST_DURATION_MS : DEFAULT_TOAST_DURATION_MS;
}
