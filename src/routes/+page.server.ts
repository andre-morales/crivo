import { getDb } from '#lib/server/db';
import { getPortfolioDashboard } from '#lib/server/portfolio/dashboard';
import { getTodayIsoDate, parseIsoDate } from '#lib/utils/date';
import type { PageServerLoad } from './$types';

/**
 * Resolve optional ?asOf=YYYY-MM-DD query parameter, falling back to today.
 */
function resolveAsOfDate(url: URL): string {
	const raw = url.searchParams.get('asOf')?.trim();
	if (!raw) return getTodayIsoDate();
	try {
		parseIsoDate(raw);
		return raw;
	} catch {
		return getTodayIsoDate();
	}
}

export const load: PageServerLoad = async ({ url }) => {
	const asOfDate = resolveAsOfDate(url);
	const dashboard = getPortfolioDashboard(getDb(), asOfDate);

	return {
		dashboard,
		asOfDate,
		todayIso: getTodayIsoDate()
	};
};
