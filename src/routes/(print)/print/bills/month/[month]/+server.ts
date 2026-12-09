import { error } from '@sveltejs/kit';
import { toYearMonth, type YearMonth } from '#lib/bills/year-month';
import { requireUserDb } from '#lib/server/auth/session';
import { loadCyclePrintableReport, type ClosedCycleReportHtml } from '#lib/server/bills/history';
import { buildPrintableHtmlHeaders } from '#lib/server/print';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const ctx = requireUserDb(locals);

	let month: YearMonth;
	let report: ClosedCycleReportHtml | null;
	try {
		month = toYearMonth(params.month);
		report = loadCyclePrintableReport(ctx, month);
		if (!report) throw null;
	} catch {
		throw error(404, 'Relatório do ciclo não encontrado.');
	}

	const download = url.searchParams.get('download') === '1';
	const filename = download ? `rateio-${month}-v${report.reportVersion}.html` : null;

	return new Response(new Uint8Array(report.reportHtml), {
		status: 200,
		headers: buildPrintableHtmlHeaders(filename)
	});
};
