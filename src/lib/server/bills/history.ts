/**
 * Tenant-scoped manual cycle closing, immutable HTML report persistence, regeneration, and history queries.
 */
import type Decimal from 'decimal.js';
import { and, desc, eq } from 'drizzle-orm';
import type { BillCycleStatus } from '#lib/bills/types';
import { formatYearMonth, type YearMonth } from '#lib/bills/year-month';
import type { UserDb } from '#lib/server/db';
import { billCycleReports, billCycles } from '#lib/server/db/schema';
import { renderPrintableHtmlBuffer } from '#lib/server/print';
import type { IsoDate } from '#lib/utils/date';
import { ZERO } from '#lib/utils/decimal';
import BillCycleReport from '../../../routes/(print)/print/bills/month/[month]/BillCycleReport.svelte';
import { type CycleWorkspaceData, getCycleWorkspace } from './cycles';

/**
 * Monotonic version of the generated closed-cycle HTML report format.
 * Increment whenever the archived report layout or contents change meaningfully.
 */
export const CURRENT_REPORT_VERSION = 1;

/**
 * Input payload for manually closing an open monthly rateio cycle.
 */
export interface CloseCycleInput {
	cycleId: number;
	closedDate: IsoDate;
	notes: string | null;
}

/**
 * Result of closing a monthly rateio cycle.
 */
export type CloseCycleResult =
	{ ok: true; referenceMonth: YearMonth } | { ok: false; error: string };

/**
 * Result of regenerating a closed cycle's archived HTML report.
 */
export type RegenerateReportResult =
	{ ok: true; reportVersion: number } | { ok: false; error: string };

/**
 * Lightweight metadata for an archived closed-cycle HTML report.
 */
export interface ClosedCycleReportMeta {
	reportVersion: number;
	createdAt: string;
	isOutdated: boolean;
}

/**
 * Archived HTML report payload returned to the `/print/bills/month/[month]` endpoint.
 */
export interface ClosedCycleReportHtml {
	reportVersion: number;
	reportHtml: Buffer;
}

/**
 * Summary item listed on `/bills` for each open or closed monthly cycle.
 */
export interface BillCycleOverviewItem {
	cycleId: number;
	referenceMonth: YearMonth;
	status: BillCycleStatus;
	closedDate: IsoDate | null;
	notes: string | null;
	entryCount: number;
	pendingEntryCount: number;
	totalSharedGross: Decimal;
	totalPersonal: Decimal;
	cappedMemberNames: string[];
}

interface RenderedCycleReportArtifact {
	reportVersion: number;
	reportHtml: Buffer;
	entryCount: number;
	totalSharedGross: Decimal;
	totalPersonal: Decimal;
	cappedMemberNamesJson: string;
}

function renderCycleReportArtifact(
	workspace: CycleWorkspaceData,
	meta: {
		referenceMonth: YearMonth;
		closedDate: IsoDate | null;
		generatedAt: string;
		notes: string | null;
	}
): RenderedCycleReportArtifact | null {
	const { evaluation } = workspace;
	if (!evaluation) {
		return null;
	}

	const reportHtml = renderPrintableHtmlBuffer(
		BillCycleReport,
		{
			reportVersion: CURRENT_REPORT_VERSION,
			referenceMonth: meta.referenceMonth,
			closedDate: meta.closedDate,
			generatedAt: meta.generatedAt,
			notes: meta.notes,
			cycleMembers: workspace.cycleMembers,
			entries: workspace.entries,
			evaluation
		},
		{ title: `Rateio — ${formatYearMonth(meta.referenceMonth)}` }
	);

	const cappedMemberNames = evaluation.members
		.filter((member) => member.wasCapped)
		.map((member) => member.memberName);

	return {
		reportVersion: CURRENT_REPORT_VERSION,
		reportHtml,
		entryCount: workspace.entries.length,
		totalSharedGross: evaluation.totalSharedGross,
		totalPersonal: evaluation.totalPersonal,
		cappedMemberNamesJson: JSON.stringify(cappedMemberNames)
	};
}

function parseCappedMemberNames(raw: string): string[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (Array.isArray(parsed)) {
			return parsed.filter((item): item is string => typeof item === 'string');
		}
	} catch {
		// Fall back to empty list if stored metadata is malformed
	}
	return [];
}

/**
 * Validate and close an open monthly cycle, persisting an immutable self-contained HTML report BLOB.
 */
export function closeBillCycle(ctx: UserDb, input: CloseCycleInput): CloseCycleResult {
	const cycle = ctx.db
		.select({
			id: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status
		})
		.from(billCycles)
		.where(and(eq(billCycles.id, input.cycleId), eq(billCycles.userId, ctx.userId)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}
	if (cycle.status === 'CLOSED') {
		return { ok: false, error: 'Este ciclo já foi fechado.' };
	}

	const workspace = getCycleWorkspace(ctx, cycle.referenceMonth);
	if (!workspace.evaluation) {
		return { ok: false, error: 'Não foi possível calcular o rateio deste ciclo.' };
	}

	if (workspace.evaluation.pendingEntryCount > 0) {
		return {
			ok: false,
			error: `Ainda há ${workspace.evaluation.pendingEntryCount} lançamentos pendentes. Confirme ou remova antes de fechar o ciclo.`
		};
	}

	const closedAt = new Date().toISOString();
	const artifact = renderCycleReportArtifact(workspace, {
		referenceMonth: cycle.referenceMonth,
		closedDate: input.closedDate,
		generatedAt: closedAt,
		notes: input.notes
	});
	if (!artifact) {
		return { ok: false, error: 'Não foi possível gerar o relatório deste ciclo.' };
	}

	ctx.db.transaction((tx) => {
		tx.update(billCycles)
			.set({
				status: 'CLOSED',
				closedDate: input.closedDate,
				closedAt,
				notes: input.notes
			})
			.where(and(eq(billCycles.id, cycle.id), eq(billCycles.userId, ctx.userId)))
			.run();

		tx.insert(billCycleReports)
			.values({
				cycleId: cycle.id,
				reportVersion: artifact.reportVersion,
				reportHtml: artifact.reportHtml,
				entryCount: artifact.entryCount,
				totalSharedGross: artifact.totalSharedGross,
				totalPersonal: artifact.totalPersonal,
				cappedMemberNamesJson: artifact.cappedMemberNamesJson,
				createdAt: closedAt
			})
			.run();
	});

	return { ok: true, referenceMonth: cycle.referenceMonth };
}

/**
 * Opt-in regeneration of a closed cycle's archived HTML report into the current report format version.
 */
export function regenerateClosedCycleReport(
	ctx: UserDb,
	referenceMonth: YearMonth
): RegenerateReportResult {
	const cycle = ctx.db
		.select({
			id: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status,
			closedDate: billCycles.closedDate,
			notes: billCycles.notes
		})
		.from(billCycles)
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();
	if (!cycle) {
		return { ok: false, error: 'Ciclo não encontrado.' };
	}
	if (cycle.status !== 'CLOSED') {
		return { ok: false, error: 'Apenas ciclos fechados possuem relatório arquivado.' };
	}

	const workspace = getCycleWorkspace(ctx, cycle.referenceMonth);
	const generatedAt = new Date().toISOString();
	const artifact = renderCycleReportArtifact(workspace, {
		referenceMonth: cycle.referenceMonth,
		closedDate: cycle.closedDate,
		generatedAt,
		notes: cycle.notes
	});
	if (!artifact) {
		return { ok: false, error: 'Não foi possível gerar o relatório deste ciclo.' };
	}

	ctx.db
		.insert(billCycleReports)
		.values({
			cycleId: cycle.id,
			reportVersion: artifact.reportVersion,
			reportHtml: artifact.reportHtml,
			entryCount: artifact.entryCount,
			totalSharedGross: artifact.totalSharedGross,
			totalPersonal: artifact.totalPersonal,
			cappedMemberNamesJson: artifact.cappedMemberNamesJson,
			createdAt: generatedAt
		})
		.onConflictDoUpdate({
			target: billCycleReports.cycleId,
			set: {
				reportVersion: artifact.reportVersion,
				reportHtml: artifact.reportHtml,
				entryCount: artifact.entryCount,
				totalSharedGross: artifact.totalSharedGross,
				totalPersonal: artifact.totalPersonal,
				cappedMemberNamesJson: artifact.cappedMemberNamesJson,
				createdAt: generatedAt
			}
		})
		.run();

	return { ok: true, reportVersion: artifact.reportVersion };
}

/**
 * List all rateio cycles (open and closed) for the current user ordered from newest to oldest month.
 * Closed cycles read their frozen scalar overview columns directly without loading the HTML BLOB.
 */
export function listBillCycleOverviews(ctx: UserDb): BillCycleOverviewItem[] {
	const rows = ctx.db
		.select({
			cycleId: billCycles.id,
			referenceMonth: billCycles.referenceMonth,
			status: billCycles.status,
			closedDate: billCycles.closedDate,
			notes: billCycles.notes,
			reportEntryCount: billCycleReports.entryCount,
			reportTotalSharedGross: billCycleReports.totalSharedGross,
			reportTotalPersonal: billCycleReports.totalPersonal,
			reportCappedMemberNamesJson: billCycleReports.cappedMemberNamesJson
		})
		.from(billCycles)
		.leftJoin(billCycleReports, eq(billCycleReports.cycleId, billCycles.id))
		.where(eq(billCycles.userId, ctx.userId))
		.orderBy(desc(billCycles.referenceMonth))
		.all();

	return rows.map((row) => {
		if (
			row.status === 'CLOSED' &&
			row.reportEntryCount !== null &&
			row.reportTotalSharedGross !== null &&
			row.reportTotalPersonal !== null &&
			row.reportCappedMemberNamesJson !== null
		) {
			return {
				cycleId: row.cycleId,
				referenceMonth: row.referenceMonth,
				status: row.status,
				closedDate: row.closedDate,
				notes: row.notes,
				entryCount: row.reportEntryCount,
				pendingEntryCount: 0,
				totalSharedGross: row.reportTotalSharedGross,
				totalPersonal: row.reportTotalPersonal,
				cappedMemberNames: parseCappedMemberNames(row.reportCappedMemberNamesJson)
			};
		}

		const workspace = getCycleWorkspace(ctx, row.referenceMonth);
		const evaluation = workspace.evaluation;
		return {
			cycleId: row.cycleId,
			referenceMonth: row.referenceMonth,
			status: row.status,
			closedDate: row.closedDate,
			notes: row.notes,
			entryCount: workspace.entries.length,
			pendingEntryCount: evaluation?.pendingEntryCount ?? 0,
			totalSharedGross: evaluation?.totalSharedGross ?? ZERO,
			totalPersonal: evaluation?.totalPersonal ?? ZERO,
			cappedMemberNames: evaluation
				? evaluation.members.filter((member) => member.wasCapped).map((member) => member.memberName)
				: []
		};
	});
}

/**
 * Load lightweight metadata for a closed cycle's archived report (without reading the HTML BLOB).
 */
export function getClosedCycleReportMeta(
	ctx: UserDb,
	referenceMonth: YearMonth
): ClosedCycleReportMeta | null {
	const row = ctx.db
		.select({
			reportVersion: billCycleReports.reportVersion,
			createdAt: billCycleReports.createdAt
		})
		.from(billCycles)
		.innerJoin(billCycleReports, eq(billCycleReports.cycleId, billCycles.id))
		.where(
			and(
				eq(billCycles.userId, ctx.userId),
				eq(billCycles.referenceMonth, referenceMonth),
				eq(billCycles.status, 'CLOSED')
			)
		)
		.get();

	if (!row) {
		return null;
	}

	return {
		reportVersion: row.reportVersion,
		createdAt: row.createdAt,
		isOutdated: row.reportVersion !== CURRENT_REPORT_VERSION
	};
}

/**
 * Load the archived HTML BLOB for a closed cycle, or render a live printable preview for an open cycle.
 */
export function loadCyclePrintableReport(
	ctx: UserDb,
	referenceMonth: YearMonth
): ClosedCycleReportHtml | null {
	const cycle = ctx.db
		.select({
			id: billCycles.id,
			status: billCycles.status,
			notes: billCycles.notes,
			reportVersion: billCycleReports.reportVersion,
			reportHtml: billCycleReports.reportHtml
		})
		.from(billCycles)
		.leftJoin(billCycleReports, eq(billCycleReports.cycleId, billCycles.id))
		.where(and(eq(billCycles.userId, ctx.userId), eq(billCycles.referenceMonth, referenceMonth)))
		.get();

	if (!cycle) {
		return null;
	}

	if (cycle.status === 'CLOSED') {
		if (cycle.reportVersion === null || cycle.reportHtml === null) {
			return null;
		}
		return {
			reportVersion: cycle.reportVersion,
			reportHtml: cycle.reportHtml
		};
	}

	const workspace = getCycleWorkspace(ctx, referenceMonth);
	const artifact = renderCycleReportArtifact(workspace, {
		referenceMonth,
		closedDate: null,
		generatedAt: new Date().toISOString(),
		notes: cycle.notes
	});
	if (!artifact) {
		return null;
	}

	return {
		reportVersion: artifact.reportVersion,
		reportHtml: artifact.reportHtml
	};
}
