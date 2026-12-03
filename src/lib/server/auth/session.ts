/**
 * Server-side user registration, authentication, and SQLite-backed session management.
 */
import { createHash, randomBytes } from 'node:crypto';
import { type Cookies, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';
import { type CrivoDb, getDb, type UserDb } from '#lib/server/db';
import { sessions, users } from '#lib/server/db/schema';
import { seedNewUser } from '#lib/server/db/seed';

export const SESSION_COOKIE_NAME = 'crivo_session';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

export interface AuthUser {
	id: number;
	username: string;
}

export type AuthResult<T = AuthUser> = { ok: true; data: T } | { ok: false; error: string };

export interface SessionValidationResult {
	user: AuthUser;
	sessionId: string;
	expiresAt: Date;
	refreshed: boolean;
}

/**
 * Register a new user account with a normalized lowercase username and scrypt password hash.
 */
export function registerUser(db: CrivoDb, username: string, password: string): AuthResult {
	const normalized = normalizeUsername(username);
	const passwordHash = hashPassword(password);

	try {
		const inserted = db.transaction(() => {
			const user = db
				.insert(users)
				.values({
					username: normalized,
					passwordHash
				})
				.returning({ id: users.id, username: users.username })
				.get();
			seedNewUser(db, user.id);
			return user;
		});

		return { ok: true, data: inserted };
	} catch (err) {
		if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
			return { ok: false, error: 'Este nome de usuário já está em uso.' };
		}
		return { ok: false, error: 'Erro ao criar conta.' };
	}
}

/**
 * Verify username and password credentials and return the authenticated user on success.
 */
export function authenticateUser(db: CrivoDb, username: string, password: string): AuthResult {
	const normalized = normalizeUsername(username);
	const row = db
		.select({
			id: users.id,
			username: users.username,
			passwordHash: users.passwordHash
		})
		.from(users)
		.where(eq(users.username, normalized))
		.get();

	if (!row || !verifyPassword(password, row.passwordHash)) {
		return { ok: false, error: 'Usuário ou senha inválidos.' };
	}

	return {
		ok: true,
		data: {
			id: row.id,
			username: row.username
		}
	};
}

/**
 * Create a new 30-day session in SQLite and return the raw cookie token alongside its hashed ID.
 */
export function createSession(
	db: CrivoDb,
	userId: number
): { token: string; sessionId: string; expiresAt: Date } {
	const token = randomBytes(32).toString('base64url');
	const sessionId = hashSessionToken(token);
	const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

	db.insert(sessions)
		.values({
			id: sessionId,
			userId,
			expiresAt: expiresAt.toISOString()
		})
		.run();

	return { token, sessionId, expiresAt };
}

/**
 * Validate a raw session token, deleting expired sessions and extending active sessions
 * when less than 15 days remain.
 */
export function validateSessionToken(db: CrivoDb, token: string): SessionValidationResult | null {
	if (!token) return null;

	const sessionId = hashSessionToken(token);
	const row = db
		.select({
			sessionId: sessions.id,
			expiresAt: sessions.expiresAt,
			userId: users.id,
			username: users.username
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(eq(sessions.id, sessionId))
		.get();

	if (!row) return null;

	const nowMs = Date.now();
	const expiresAtMs = Date.parse(row.expiresAt);
	if (Number.isNaN(expiresAtMs) || expiresAtMs <= nowMs) {
		db.delete(sessions).where(eq(sessions.id, sessionId)).run();
		return null;
	}

	let expiresAt = new Date(expiresAtMs);
	let refreshed = false;

	if (expiresAtMs - nowMs < SESSION_REFRESH_THRESHOLD_MS) {
		expiresAt = new Date(nowMs + SESSION_TTL_MS);
		refreshed = true;
		db.update(sessions)
			.set({ expiresAt: expiresAt.toISOString() })
			.where(eq(sessions.id, sessionId))
			.run();
	}

	return {
		user: {
			id: row.userId,
			username: row.username
		},
		sessionId: row.sessionId,
		expiresAt,
		refreshed
	};
}

/**
 * Delete a session row from SQLite by its hashed session ID.
 */
export function invalidateSession(db: CrivoDb, sessionId: string): void {
	db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

/**
 * Persist the HTTP-only session cookie on the response.
 */
export function setSessionCookie(
	cookies: Cookies,
	token: string,
	expiresAt: Date,
	isSecure: boolean
): void {
	cookies.set(SESSION_COOKIE_NAME, token, {
		httpOnly: true,
		sameSite: 'lax',
		path: '/',
		secure: isSecure,
		expires: expiresAt
	});
}

/**
 * Remove the session cookie from the browser.
 */
export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}

/**
 * Extract a tenant-scoped `UserDb` from `event.locals`, throwing 401 if unauthenticated.
 */
export function requireUserDb(locals: App.Locals): UserDb {
	if (!locals.user) {
		throw error(401, 'Não autenticado.');
	}
	return {
		db: getDb(),
		userId: locals.user.id
	};
}

/**
 * Derive the deterministic SHA-256 hex session ID from a raw cookie token.
 */
function hashSessionToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/**
 * Normalize a username for case-insensitive lookup and storage.
 */
function normalizeUsername(username: string): string {
	return username.trim().toLowerCase();
}
