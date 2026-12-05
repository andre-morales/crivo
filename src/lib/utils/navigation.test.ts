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
		expect(resolveActiveArea('/bills-other')).toBe('investments');
	});

	it('maps portfolio routes to investments', () => {
		expect(resolveActiveArea('/dashboard')).toBe('investments');
		expect(resolveActiveArea('/compare')).toBe('investments');
		expect(resolveActiveArea('/assets')).toBe('investments');
		expect(resolveActiveArea('/assets/42')).toBe('investments');
		expect(resolveActiveArea('/ledger')).toBe('investments');
		expect(resolveActiveArea('/settings')).toBe('investments');
	});
});

describe('isNavItemActive', () => {
	it('matches root exactly', () => {
		expect(isNavItemActive('/', '/')).toBe(true);
		expect(isNavItemActive('/dashboard', '/')).toBe(false);
	});

	it('matches exact route or nested sub-paths without matching unrelated prefixes', () => {
		expect(isNavItemActive('/assets', '/assets')).toBe(true);
		expect(isNavItemActive('/assets/42', '/assets')).toBe(true);
		expect(isNavItemActive('/assets-old', '/assets')).toBe(false);
		expect(isNavItemActive('/dashboard', '/dashboard')).toBe(true);
		expect(isNavItemActive('/bills', '/dashboard')).toBe(false);
	});

	it('respects exact flag so /bills/settings does not highlight /bills', () => {
		expect(isNavItemActive('/bills', '/bills', true)).toBe(true);
		expect(isNavItemActive('/bills/settings', '/bills', true)).toBe(false);
		expect(isNavItemActive('/bills/settings', '/bills/settings')).toBe(true);
	});
});
