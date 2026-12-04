import type { TooltipItem } from 'chart.js';
import { describe, expect, it } from 'vitest';
import { d } from '#lib/finance/decimal';
import type { PortfolioPerformanceSeries } from '#lib/finance/performance/types';
import { toIsoDate } from '#lib/utils/date';
import {
	buildPerformanceChartOptions,
	formatAxisDate,
	formatMonthYear,
	rebaseToPeriodReturns,
	resolveWindowStartIndex,
	selectTwrLevels
} from './performance-chart';

describe('resolveWindowStartIndex', () => {
	const dates = [
		toIsoDate('2024-01-02'),
		toIsoDate('2024-06-20'),
		toIsoDate('2024-12-30'),
		toIsoDate('2025-01-02'),
		toIsoDate('2025-05-01'),
		toIsoDate('2025-06-02'),
		toIsoDate('2025-06-15')
	];

	it('returns 0 for ALL or short timelines and clamps non-ALL timeframes to at least 2 points', () => {
		expect(resolveWindowStartIndex(dates, 'ALL')).toBe(0);
		expect(resolveWindowStartIndex([toIsoDate('2025-06-01'), toIsoDate('2025-06-15')], '1M')).toBe(
			0
		);
		expect(resolveWindowStartIndex(dates, 'YTD')).toBe(3);
		expect(resolveWindowStartIndex(dates, '1M')).toBe(5);
		expect(resolveWindowStartIndex(dates, '6M')).toBe(2);
		expect(resolveWindowStartIndex(dates, '1A')).toBe(1);
	});
});

describe('rebaseToPeriodReturns & selectTwrLevels', () => {
	it('rebases wealth levels from startIdx to 0 cumulative return', () => {
		const levels = [d('1'), d('1.10'), d('1.32')];
		const rebased = rebaseToPeriodReturns(levels, 1);
		expect(rebased.map((v) => v.toFixed(2))).toEqual(['0.00', '0.20']);
	});

	it('picks the matching curve/market and gross/net level series', () => {
		const series: PortfolioPerformanceSeries = {
			dates: [toIsoDate('2025-01-02'), toIsoDate('2025-01-03')],
			curveGrossLevels: [d('1'), d('1.04')],
			curveNetLevels: [d('1'), d('1.03')],
			marketGrossLevels: [d('1'), d('1.02')],
			marketNetLevels: [d('1'), d('1.01')],
			hasMarketData: true,
			isPortfolioEstimated: false,
			benchmarks: []
		};

		expect(selectTwrLevels(series, 'CURVE', 'GROSS')[1].toFixed(2)).toBe('1.04');
		expect(selectTwrLevels(series, 'CURVE', 'NET')[1].toFixed(2)).toBe('1.03');
		expect(selectTwrLevels(series, 'MARKET', 'GROSS')[1].toFixed(2)).toBe('1.02');
		expect(selectTwrLevels(series, 'MARKET', 'NET')[1].toFixed(2)).toBe('1.01');
	});
});

describe('date axis formatters', () => {
	it('formats short spans as DD/MM, long spans as MM/YY, and footnotes as MM/YYYY', () => {
		const sample = toIsoDate('2025-03-09');
		expect(formatAxisDate(sample, false)).toBe('09/03');
		expect(formatAxisDate(sample, true)).toBe('03/25');
		expect(formatMonthYear(toIsoDate('2025-03-01'))).toBe('03/2025');
	});
});

describe('buildPerformanceChartOptions', () => {
	const dates = [toIsoDate('2025-01-02'), toIsoDate('2025-06-15')];

	it('formats PERCENT tooltips, axis ticks, and optional afterBody', () => {
		const options = buildPerformanceChartOptions({
			dates,
			unit: 'PERCENT',
			afterBody: (idx) => [`idx:${idx}`]
		});
		const callbacks = options.plugins!.tooltip!.callbacks!;
		const titleFn = callbacks.title as (items: Array<TooltipItem<'line'>>) => string;
		const labelFn = callbacks.label as (item: TooltipItem<'line'>) => string;
		const afterFn = callbacks.afterBody as (items: Array<TooltipItem<'line'>>) => string[];
		const yTickFn = options.scales!.y!.ticks!.callback as (value: number) => string;

		const mockItem = {
			dataIndex: 1,
			parsed: { y: 12.5 },
			dataset: { label: 'Carteira' }
		} as TooltipItem<'line'>;

		expect(titleFn([mockItem])).toBe('15/06/2025');
		expect(labelFn(mockItem)).toBe(' Carteira: +12,50%');
		expect(afterFn([mockItem])).toEqual(['idx:1']);
		expect(yTickFn(12.5)).toBe('+12,5%');
	});

	it('formats BRL tooltips and compact million-scale axis ticks', () => {
		const options = buildPerformanceChartOptions({ dates, unit: 'BRL' });
		const callbacks = options.plugins!.tooltip!.callbacks!;
		const labelFn = callbacks.label as (item: TooltipItem<'line'>) => string;
		const yTickFn = options.scales!.y!.ticks!.callback as (value: number) => string;

		const mockItem = {
			dataIndex: 0,
			parsed: { y: 15250.5 },
			dataset: { label: 'CDI' }
		} as TooltipItem<'line'>;

		expect(labelFn(mockItem)).toContain('CDI:');
		expect(labelFn(mockItem)).toContain('15.250,50');
		expect(yTickFn(25000)).toContain('25.000');
		expect(yTickFn(1_250_000)).toBe('R$ 1,25 mi');
	});
});
