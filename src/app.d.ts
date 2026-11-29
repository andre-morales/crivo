import type { AuthUser } from '#lib/server/auth/session';

declare global {
	namespace App {
		interface Locals {
			user: AuthUser | null;
			sessionId: string | null;
		}
	}
}

export {};
