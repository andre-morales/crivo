import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';

describe('password hashing', () => {
	it('hashes and verifies a password round-trip', () => {
		const hash = hashPassword('minha-senha-segura');
		expect(hash).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
		expect(verifyPassword('minha-senha-segura', hash)).toBe(true);
		expect(verifyPassword('senha-errada', hash)).toBe(false);
	});

	it('generates a unique random salt for identical passwords', () => {
		const first = hashPassword('mesma-senha');
		const second = hashPassword('mesma-senha');
		expect(first).not.toBe(second);
		expect(verifyPassword('mesma-senha', first)).toBe(true);
		expect(verifyPassword('mesma-senha', second)).toBe(true);
	});

	it('rejects malformed stored hashes safely', () => {
		expect(verifyPassword('admin', '')).toBe(false);
		expect(verifyPassword('admin', 'scrypt:abc:def')).toBe(false);
		expect(verifyPassword('admin', 'bcrypt:00:00')).toBe(false);
		expect(verifyPassword('admin', `scrypt:${'z'.repeat(32)}:${'0'.repeat(128)}`)).toBe(false);
	});
});
