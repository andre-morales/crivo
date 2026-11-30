import { requireUserDb } from '#lib/server/auth/session';
import { getPortfolioDashboard } from '#lib/server/portfolio/dashboard';
import { getTodayIsoDate, parseIsoDate, toIsoDate, type IsoDate } from '#lib/utils/date';
import type { PageServerLoad } from './$types';

/**
 * Resolve optional ?asOf=YYYY-MM-DD query parameter, falling back to today.
 */
function resolveAsOfDate(url: URL): IsoDate {
	const raw = url.searchParams.get('asOf')?.trim();
	if (!raw) return getTodayIsoDate();
	try {
		return toIsoDate(raw);
	} catch {
		return getTodayIsoDate();
	}
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const asOfDate = resolveAsOfDate(url);
	const dashboard = getPortfolioDashboard(requireUserDb(locals), asOfDate);

	return {
		dashboard,
		asOfDate,
		todayIso: getTodayIsoDate()
	};
};
