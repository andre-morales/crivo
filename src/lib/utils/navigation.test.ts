import { describe, expect, it } from 'vitest';
import { isNavItemActive, resolveActiveArea } from './navigation';

describe('resolveActiveArea', () => {
	it('maps root pathname to home', () => {
		expect(resolveActiveArea('/')).toBe('home');
	});

	it('maps /bills and nested /bills/* paths to bills without matching sibling prefixes', () => {
		expect(resolveActiveArea('/bills')).toBe('bills');
		expect(resolveActiveArea('/bills/month/2026-12')).toBe('bills');
		expect(resolveActiveArea('/bills/2026-12')).toBe('bills');
		expect(resolveActiveArea('/bills-other')).toBe('home');
	});

	it('maps /assistant and nested /assistant/* paths to assistant without matching sibling prefixes', () => {
		expect(resolveActiveArea('/assistant')).toBe('assistant');
		expect(resolveActiveArea('/assistant/history')).toBe('assistant');
		expect(resolveActiveArea('/assistant-other')).toBe('home');
	});

	it('maps /settings and nested /settings/* paths to settings without matching sibling prefixes', () => {
		expect(resolveActiveArea('/settings')).toBe('settings');
		expect(resolveActiveArea('/settings/advanced')).toBe('settings');
		expect(resolveActiveArea('/settings-other')).toBe('home');
	});

	it('maps /investments and nested /investments/* paths to investments without matching sibling prefixes', () => {
		expect(resolveActiveArea('/investments')).toBe('investments');
		expect(resolveActiveArea('/investments/dashboard')).toBe('investments');
		expect(resolveActiveArea('/investments/compare')).toBe('investments');
		expect(resolveActiveArea('/investments/assets')).toBe('investments');
		expect(resolveActiveArea('/investments/assets/42')).toBe('investments');
		expect(resolveActiveArea('/investments/ledger')).toBe('investments');
		expect(resolveActiveArea('/investments/settings')).toBe('investments');
		expect(resolveActiveArea('/investments-other')).toBe('home');
	});
});

describe('isNavItemActive', () => {
	it('matches root exactly', () => {
		expect(isNavItemActive('/', '/')).toBe(true);
		expect(isNavItemActive('/investments/dashboard', '/')).toBe(false);
	});

	it('matches exact route or nested sub-paths without matching unrelated prefixes', () => {
		expect(isNavItemActive('/investments/assets', '/investments/assets')).toBe(true);
		expect(isNavItemActive('/investments/assets/42', '/investments/assets')).toBe(true);
		expect(isNavItemActive('/investments/assets-old', '/investments/assets')).toBe(false);
		expect(isNavItemActive('/investments/dashboard', '/investments/dashboard')).toBe(true);
		expect(isNavItemActive('/bills', '/investments/dashboard')).toBe(false);
	});

	it('respects exact flag so /bills/settings does not highlight /bills', () => {
		expect(isNavItemActive('/bills', '/bills', true)).toBe(true);
		expect(isNavItemActive('/bills/settings', '/bills', true)).toBe(false);
		expect(isNavItemActive('/bills/settings', '/bills/settings')).toBe(true);
	});
});
