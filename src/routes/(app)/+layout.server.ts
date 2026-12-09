import { requireUserDb } from '#lib/server/auth/session';
import { consumeFlashToast } from '#lib/server/toast';
import { getUiState } from '#lib/server/ui-state';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const railExpanded = locals.user ? getUiState(requireUserDb(locals), 'nav.railExpanded') : false;
	const flashToast = consumeFlashToast();

	return {
		user: locals.user,
		railExpanded,
		flashToast
	};
};
