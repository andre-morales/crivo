/**
 * Node crypto password hashing and verification using scrypt and timing-safe comparison.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SALT_BYTES = 16;
const KEY_BYTES = 64;
const HASH_PREFIX = 'scrypt';

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 */
export function hashPassword(password: string): string {
	const salt = randomBytes(SALT_BYTES).toString('hex');
	const derivedKey = scryptSync(password, salt, KEY_BYTES).toString('hex');
	return `${HASH_PREFIX}:${salt}:${derivedKey}`;
}

/**
 * Verify a plaintext password against a stored `scrypt:<salt>:<hash>` digest.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
	const parts = storedHash.split(':');
	if (parts.length !== 3) return false;

	const [prefix, salt, keyHex] = parts;
	if (prefix !== HASH_PREFIX || salt.length !== SALT_BYTES * 2 || keyHex.length !== KEY_BYTES * 2) {
		return false;
	}

	if (!/^[0-9a-f]+$/i.test(salt) || !/^[0-9a-f]+$/i.test(keyHex)) {
		return false;
	}

	const expected = Buffer.from(keyHex, 'hex');
	const actual = scryptSync(password, salt, KEY_BYTES);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}
