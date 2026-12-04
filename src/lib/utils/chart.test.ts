import type { ChartData } from 'chart.js';
import { describe, expect, it } from 'vitest';
import {
	cloneChartData,
	getAllocationSliceColor,
	getPerformanceSeriesColor,
	syncChartData
} from '#lib/utils/chart';

describe('cloneChartData', () => {
	it('detaches top-level object and dataset references without mutating the source', () => {
		const source: ChartData<'line'> = {
			labels: ['01/01', '02/01'],
			datasets: [
				{ label: 'Carteira', data: [0, 1.5] },
				{ label: 'CDI', data: [0, 0.8], hidden: false }
			]
		};

		const cloned = cloneChartData(source);

		expect(cloned).not.toBe(source);
		expect(cloned.datasets).not.toBe(source.datasets);
		expect(cloned.datasets[0]).not.toBe(source.datasets[0]);
		expect(cloned.datasets[1]).not.toBe(source.datasets[1]);
		expect(cloned).toEqual(source);

		cloned.datasets[0].label = 'Mutated';
		expect(source.datasets[0].label).toBe('Carteira');
	});
});

describe('syncChartData', () => {
	it('preserves dataset object references, updates fields, and keeps Chart.js internal keys', () => {
		const target = cloneChartData<'line'>({
			labels: ['01/01', '02/01'],
			datasets: [
				{ label: 'Carteira', data: [0, 1.5], borderDash: [4, 3] },
				{ label: 'CDI', data: [0, 0.8], hidden: false }
			]
		});
		const firstRef = target.datasets[0];
		const secondRef = target.datasets[1];
		Reflect.set(firstRef, '_decimated', true);

		syncChartData<'line'>(target, {
			labels: ['02/01', '03/01'],
			datasets: [
				{ label: 'Carteira', data: [0, 2.1] },
				{ label: 'CDI', data: [0, 1.1], hidden: true }
			]
		});

		expect(target.labels).toEqual(['02/01', '03/01']);
		expect(target.datasets[0]).toBe(firstRef);
		expect(target.datasets[1]).toBe(secondRef);
		expect(target.datasets[0].data).toEqual([0, 2.1]);
		expect(target.datasets[0].borderDash).toBeUndefined();
		expect(Reflect.get(target.datasets[0], '_decimated')).toBe(true);
		expect(target.datasets[1].hidden).toBe(true);
	});

	it('appends new datasets as clones and truncates removed datasets', () => {
		const target = cloneChartData<'line'>({
			labels: ['01/01'],
			datasets: [{ label: 'Carteira', data: [0] }]
		});
		const incomingAdded = { label: 'IPCA', data: [0.5], hidden: false };

		syncChartData<'line'>(target, {
			labels: ['01/01'],
			datasets: [{ label: 'Carteira', data: [0] }, incomingAdded]
		});

		expect(target.datasets).toHaveLength(2);
		expect(target.datasets[1]).toEqual(incomingAdded);
		expect(target.datasets[1]).not.toBe(incomingAdded);

		syncChartData<'line'>(target, {
			labels: ['01/01'],
			datasets: [{ label: 'Carteira', data: [0] }]
		});

		expect(target.datasets).toHaveLength(1);
		expect(target.datasets[0].label).toBe('Carteira');
	});
});

describe('chart color helpers', () => {
	it('returns pinned colors for known allocation and performance keys', () => {
		expect(getAllocationSliceColor('IPCA_PLUS')).toBe('#1d4ed8');
		expect(getAllocationSliceColor('RENDA_FIXA')).toBe('#1d4ed8');
		expect(getPerformanceSeriesColor('PORTFOLIO')).toBe('#1d4ed8');
		expect(getPerformanceSeriesColor('CDI')).toBe('#0d9488');
	});

	it('returns deterministic valid hex colors for unknown keys', () => {
		const allocA1 = getAllocationSliceColor('UP_TO_1Y');
		const allocA2 = getAllocationSliceColor('UP_TO_1Y');
		const perfA1 = getPerformanceSeriesColor('IMAB11.SA');
		const perfA2 = getPerformanceSeriesColor('IMAB11.SA');

		expect(allocA1).toBe(allocA2);
		expect(allocA1).toMatch(/^#[0-9a-f]{6}$/i);
		expect(perfA1).toBe(perfA2);
		expect(perfA1).toMatch(/^#[0-9a-f]{6}$/i);
	});
});
