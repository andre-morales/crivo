/**
 * Shared timeframe windowing, TWR rebasing, date formatting, and Chart.js
 * configuration helpers for portfolio performance & comparison charts.
 */
import type { ChartDataset, ChartOptions, TooltipItem } from 'chart.js';
import type Decimal from 'decimal.js';
import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
import type { GrossNet, ValuationTracks } from '#lib/finance/valuation';
import { getPerformanceSeriesColor } from '#lib/utils/chart';
import { addMonths, formatIsoDate, type IsoDate, isoToBrDate, parseIsoDate } from '#lib/utils/date';
import { d, formatBRL, formatPercent, HUNDRED, ONE } from '#lib/utils/decimal';

export type Timeframe = '1M' | '3M' | '6M' | 'YTD' | '1A' | 'ALL';
export type TaxBasis = 'GROSS' | 'NET';
export type ValuationMode = 'CURVE' | 'MARKET';

export const TAX_BASIS_OPTIONS: ReadonlyArray<{ value: TaxBasis; label: string }> = [
	{ value: 'GROSS', label: 'Bruto' },
	{ value: 'NET', label: 'Líquido' }
];

export const VALUATION_MODE_OPTIONS: ReadonlyArray<{ value: ValuationMode; label: string }> = [
	{ value: 'CURVE', label: 'Na Curva' },
	{ value: 'MARKET', label: 'A Mercado' }
];

export const TIMEFRAME_OPTIONS: ReadonlyArray<{ value: Timeframe; label: string }> = [
	{ value: '1M', label: '1M' },
	{ value: '3M', label: '3M' },
	{ value: '6M', label: '6M' },
	{ value: 'YTD', label: 'YTD' },
	{ value: '1A', label: '1A' },
	{ value: 'ALL', label: 'Tudo' }
];

export const TOTAL_INVESTED_DASH: number[] = [5, 4];

const BENCHMARK_DASHES: Partial<Record<AvailableBenchmarkId, number[]>> = {
	CDI: [],
	IPCA: [4, 3],
	SELIC: [6, 4]
};

const TIMEFRAME_MONTHS: Partial<Record<Timeframe, number>> = {
	'1M': 1,
	'3M': 3,
	'6M': 6,
	'1A': 12
};

const brlAxisFormatter = new Intl.NumberFormat('pt-BR', {
	style: 'currency',
	currency: 'BRL',
	maximumFractionDigits: 0
});

/**
 * Resolve the inclusive start index in `dates` for the selected timeframe.
 */
export function resolveWindowStartIndex(dates: readonly IsoDate[], tf: Timeframe): number {
	if (tf === 'ALL' || dates.length <= 2) return 0;

	const endIso = dates[dates.length - 1];
	const { year, month, day } = parseIsoDate(endIso);
	let targetIso: IsoDate;

	if (tf === 'YTD') {
		targetIso = formatIsoDate(year, 1, 1);
	} else {
		const monthsBack = TIMEFRAME_MONTHS[tf] ?? 12;
		const shifted = addMonths(year, month, -monthsBack);
		const lastDay = new Date(Date.UTC(shifted.year, shifted.month, 0)).getUTCDate();
		targetIso = formatIsoDate(shifted.year, shifted.month, Math.min(day, lastDay));
	}

	const idx = dates.findIndex((dt) => dt >= targetIso);
	if (idx <= 0) return 0;
	return Math.min(idx, dates.length - 2);
}

/**
 * Rebase a wealth-index slice `[startIdx..end]` to period cumulative returns starting at 0.
 */
export function rebaseToPeriodReturns(levels: readonly Decimal[], startIdx: number): Decimal[] {
	const base = levels[startIdx];
	return levels.slice(startIdx).map((lvl) => lvl.div(base).minus(ONE));
}

/**
 * Select either the `gross` or `net` branch of a `GrossNet` pair for `taxBasis`.
 */
export function selectGrossNet<T>(pair: GrossNet<T>, taxBasis: TaxBasis): T {
	return taxBasis === 'NET' ? pair.net : pair.gross;
}

/**
 * Select the matching curve/market and gross/net track for `valuationMode` and `taxBasis`.
 */
export function selectValuationTrack<T>(
	tracks: ValuationTracks<T>,
	valuationMode: ValuationMode,
	taxBasis: TaxBasis
): T {
	return selectGrossNet(valuationMode === 'MARKET' ? tracks.market : tracks.curve, taxBasis);
}

/**
 * Format an ISO date compactly for the X-axis depending on window span.
 */
export function formatAxisDate(iso: IsoDate, longSpan: boolean): string {
	const { year, month, day } = parseIsoDate(iso);
	if (longSpan) {
		return `${String(month).padStart(2, '0')}/${String(year).slice(-2)}`;
	}
	return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

/**
 * Format an ISO `YYYY-MM-01` date as `MM/YYYY` for benchmark freshness footnotes.
 */
export function formatMonthYear(iso: IsoDate): string {
	const { year, month } = parseIsoDate(iso);
	return `${String(month).padStart(2, '0')}/${year}`;
}

/**
 * Convert decimal return fractions into 2-decimal percentage chart points.
 */
export function toPercentChartPoints(returns: readonly Decimal[]): number[] {
	return returns.map((v) => v.times(HUNDRED).toDecimalPlaces(2).toNumber());
}

/**
 * Convert BRL `Decimal` wealth values into 2-decimal numeric chart points.
 */
export function toBrlChartPoints(values: readonly Decimal[]): number[] {
	return values.map((v) => v.toDecimalPlaces(2).toNumber());
}

/**
 * Build the primary Chart.js line dataset for the user's portfolio series.
 */
export function buildPortfolioLineDataset(
	label: string,
	data: number[]
): ChartDataset<'line', number[]> {
	return {
		label,
		data,
		borderColor: getPerformanceSeriesColor('PORTFOLIO'),
		backgroundColor: 'rgba(29, 78, 216, 0.06)',
		borderWidth: 2.5,
		fill: true,
		tension: 0.12,
		pointRadius: 0,
		pointHoverRadius: 4
	};
}

/**
 * Build a Chart.js line dataset for a benchmark series with consistent dash and hover styling.
 */
export function buildBenchmarkLineDataset(params: {
	id: AvailableBenchmarkId;
	label: string;
	data: number[];
	color?: string;
	hidden: boolean;
}): ChartDataset<'line', number[]> {
	return {
		label: params.label,
		data: params.data,
		borderColor: params.color ?? getPerformanceSeriesColor(params.id),
		borderWidth: 1.8,
		borderDash: BENCHMARK_DASHES[params.id] ?? [],
		fill: false,
		tension: 0.12,
		pointRadius: 0,
		pointHoverRadius: 3,
		hidden: params.hidden
	};
}

/**
 * Build the `% do CDI` tooltip `afterBody` callback for TWR return charts.
 */
export function buildCdiAfterBodyCallback(
	portfolioReturns: readonly Decimal[],
	cdiReturns: readonly Decimal[] | null
): (dataIndex: number) => string[] {
	return (idx) => {
		if (!cdiReturns) return [];
		const cdiAtIdx = cdiReturns[idx];
		if (!cdiAtIdx.gt('0.0001')) return [];
		return [` % do CDI: ${formatPercent(portfolioReturns[idx].div(cdiAtIdx), 2)}`];
	};
}

/**
 * Build shared Chart.js line options configured for either cumulative `%` return or `R$` wealth.
 */
export function buildPerformanceChartOptions(params: {
	dates: readonly IsoDate[];
	unit: 'PERCENT' | 'BRL';
	afterBody?: (dataIndex: number) => string[];
}): ChartOptions<'line'> {
	const { dates, unit, afterBody } = params;

	return {
		responsive: true,
		maintainAspectRatio: false,
		animation: {
			duration: 220
		},
		interaction: {
			mode: 'index',
			intersect: false
		},
		plugins: {
			legend: {
				display: false
			},
			tooltip: {
				padding: 10,
				cornerRadius: 6,
				callbacks: {
					title: (items: Array<TooltipItem<'line'>>) => {
						if (items.length === 0) return '';
						return isoToBrDate(dates[items[0].dataIndex]);
					},
					label: (ctx: TooltipItem<'line'>) => {
						const raw = ctx.parsed.y ?? 0;
						const labelName = ctx.dataset.label ?? '';
						if (unit === 'BRL') {
							return ` ${labelName}: ${formatBRL(d(raw))}`;
						}
						const sign = raw > 0 ? '+' : '';
						return ` ${labelName}: ${sign}${formatPercent(d(raw).div(HUNDRED), 2)}`;
					},
					...(afterBody
						? {
								afterBody: (items: Array<TooltipItem<'line'>>) => {
									if (items.length === 0) return [];
									return afterBody(items[0].dataIndex);
								}
							}
						: {})
				}
			}
		},
		scales: {
			x: {
				grid: {
					display: false
				},
				ticks: {
					maxRotation: 0,
					autoSkip: true,
					maxTicksLimit: 8,
					color: '#64748b',
					font: {
						size: 11
					}
				}
			},
			y: {
				grid: {
					color: '#e2e8f0'
				},
				ticks: {
					color: '#64748b',
					font: {
						size: 11
					},
					callback: (value: string | number) => {
						const num = typeof value === 'number' ? value : Number(value);
						if (unit === 'BRL') {
							return formatBrlAxisTick(num);
						}
						const prefix = num > 0 ? '+' : '';
						return `${prefix}${num.toFixed(1).replace('.', ',')}%`;
					}
				}
			}
		}
	};
}

/**
 * Format a numeric Y-axis tick in BRL, compacting values at or above R$ 1,000,000.
 */
function formatBrlAxisTick(value: number): string {
	if (Math.abs(value) >= 1_000_000) {
		return `R$ ${(value / 1_000_000).toFixed(2).replace('.', ',')} mi`;
	}
	return brlAxisFormatter.format(value);
}
