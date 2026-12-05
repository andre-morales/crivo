import type { AuthUser } from '#lib/server/auth/session';
import type { ContextualTopbar } from '#lib/utils/navigation';

declare global {
	namespace App {
		interface Locals {
			user: AuthUser | null;
			sessionId: string | null;
		}
		interface PageData {
			topbar?: ContextualTopbar;
		}
	}
}

export {};
