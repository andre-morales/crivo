import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { consumeFlashToast, FLASH_TOAST_COOKIE_NAME, setFlashToast, toast } from './toast';

interface RecordedCookieWrite {
	value: string;
	opts: unknown;
}

interface MockEvent {
	cookies: Cookies;
	url: URL;
}

let currentEvent: MockEvent;

vi.mock('$app/server', () => ({
	getRequestEvent: () => currentEvent
}));

function setupMockEvent(
	initial: Record<string, string> = {},
	urlString = 'https://crivo.local/assets'
) {
	const store = new Map<string, string>(Object.entries(initial));
	const sets: RecordedCookieWrite[] = [];
	const deletes: string[] = [];

	const cookies: Cookies = {
		get(name) {
			return store.get(name);
		},
		getAll() {
			return Array.from(store.entries(), ([name, value]) => ({ name, value }));
		},
		set(name, value, opts) {
			store.set(name, value);
			sets.push({ value, opts });
		},
		delete(name) {
			store.delete(name);
			deletes.push(name);
		},
		parse(header) {
			return { name: header, value: '' };
		},
		serialize(name, value) {
			return `${name}=${value}`;
		}
	};

	currentEvent = { cookies, url: new URL(urlString) };
	return { store, sets, deletes };
}

describe('flash toast cookies', () => {
	it('writes an httpOnly short-lived cookie and consumes it once', () => {
		const { store, sets, deletes } = setupMockEvent({}, 'https://crivo.local/assets');

		setFlashToast('success', '  Ativo removido.  ');
		expect(store.has(FLASH_TOAST_COOKIE_NAME)).toBe(true);
		expect(sets[0]?.opts).toMatchObject({
			httpOnly: true,
			sameSite: 'lax',
			path: '/',
			secure: true,
			maxAge: 60
		});

		const firstRead = consumeFlashToast();
		expect(firstRead).toEqual({ variant: 'success', message: 'Ativo removido.' });
		expect(deletes).toEqual([FLASH_TOAST_COOKIE_NAME]);
		expect(store.has(FLASH_TOAST_COOKIE_NAME)).toBe(false);

		const secondRead = consumeFlashToast();
		expect(secondRead).toBeNull();
	});

	it('sets secure to false on plain HTTP requests', () => {
		const { sets } = setupMockEvent({}, 'http://192.168.1.10:3000/assets');

		setFlashToast('info', 'Salvo.');
		expect(sets[0]?.opts).toMatchObject({ secure: false });
	});

	it('returns null without deleting when cookie is absent', () => {
		const { deletes } = setupMockEvent();

		expect(consumeFlashToast()).toBeNull();
		expect(deletes).toEqual([]);
	});

	it('deletes malformed JSON cookies and returns null', () => {
		const { store, deletes } = setupMockEvent({
			[FLASH_TOAST_COOKIE_NAME]: '{not-json'
		});

		expect(consumeFlashToast()).toBeNull();
		expect(deletes).toEqual([FLASH_TOAST_COOKIE_NAME]);
		expect(store.has(FLASH_TOAST_COOKIE_NAME)).toBe(false);
	});

	it('deletes invalid toast payload cookies and returns null', () => {
		const { store, deletes } = setupMockEvent({
			[FLASH_TOAST_COOKIE_NAME]: JSON.stringify({ variant: 'bogus', message: 'Oi' })
		});

		expect(consumeFlashToast()).toBeNull();
		expect(deletes).toEqual([FLASH_TOAST_COOKIE_NAME]);
		expect(store.has(FLASH_TOAST_COOKIE_NAME)).toBe(false);
	});
});

describe('toast', () => {
	it('wraps a toast payload under the toast key and supports spreading with other fields', () => {
		expect(toast('success', 'Salvo.')).toEqual({
			toast: { variant: 'success', message: 'Salvo.' }
		});
		expect({ createdId: 7, ...toast('info', 'Criado.') }).toEqual({
			createdId: 7,
			toast: { variant: 'info', message: 'Criado.' }
		});
	});
});
