import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOAST_DURATION_MS, ERROR_TOAST_DURATION_MS } from '#lib/utils/toast';
import { createToastController, getToastContext } from './toast.svelte';

describe('createToastController', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('auto-dismisses success/info/warning after 4s and errors after 6s', () => {
		const controller = createToastController();

		controller.success('Salvo.');
		expect(controller.current?.variant).toBe('success');
		expect(controller.current?.message).toBe('Salvo.');

		vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS - 1);
		expect(controller.current).not.toBeNull();

		vi.advanceTimersByTime(1);
		expect(controller.current).toBeNull();

		controller.error('Falha ao salvar.');
		expect(controller.current?.variant).toBe('error');

		vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS);
		expect(controller.current).not.toBeNull();

		vi.advanceTimersByTime(ERROR_TOAST_DURATION_MS - DEFAULT_TOAST_DURATION_MS);
		expect(controller.current).toBeNull();
	});

	it('supports warning and info variants while ignoring blank messages', () => {
		const controller = createToastController();

		expect(controller.info('   ')).toBe(0);
		expect(controller.current).toBeNull();

		controller.warning('Atenção.');
		expect(controller.current?.variant).toBe('warning');
		expect(controller.current?.durationMs).toBe(DEFAULT_TOAST_DURATION_MS);

		vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS);
		expect(controller.current).toBeNull();

		controller.info('Sincronizado.');
		expect(controller.current?.variant).toBe('info');
		controller.destroy();
	});

	it('replaces the active toast in place with a fresh timer and incremented id', () => {
		const controller = createToastController();

		const firstId = controller.success('Item 1');
		vi.advanceTimersByTime(3000);

		const secondId = controller.success('Item 1');
		expect(secondId).toBeGreaterThan(firstId);
		expect(controller.current?.id).toBe(secondId);

		vi.advanceTimersByTime(2000);
		expect(controller.current?.id).toBe(secondId);

		vi.advanceTimersByTime(2000);
		expect(controller.current).toBeNull();
	});

	it('pauses and resumes remaining time cleanly and handles idempotent calls', () => {
		const controller = createToastController();

		controller.success('Pausável');
		vi.advanceTimersByTime(1500);

		controller.pause();
		controller.pause();
		vi.advanceTimersByTime(10_000);
		expect(controller.current?.message).toBe('Pausável');

		controller.resume();
		controller.resume();
		vi.advanceTimersByTime(2499);
		expect(controller.current).not.toBeNull();

		vi.advanceTimersByTime(1);
		expect(controller.current).toBeNull();
	});

	it('dismisses only matching id when provided, or current when omitted', () => {
		const controller = createToastController();

		const id = controller.success('Ativo');
		controller.dismiss(id + 99);
		expect(controller.current?.id).toBe(id);

		controller.dismiss(id);
		expect(controller.current).toBeNull();

		controller.info('Outro');
		controller.dismiss();
		expect(controller.current).toBeNull();
	});

	it('cancels active timers on destroy', () => {
		const controller = createToastController();

		controller.success('Ativo');
		controller.destroy();

		vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS + 1000);
		expect(controller.current?.message).toBe('Ativo');
	});
});

describe('getToastContext', () => {
	it('throws when called outside Svelte component initialization', () => {
		expect(() => getToastContext()).toThrow();
	});
});
