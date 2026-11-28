/**
 * Shared tree-shaken Chart.js registration and palette helpers for Crivo charts.
 */
import {
	ArcElement,
	CategoryScale,
	Chart,
	type ChartData,
	type ChartType,
	DoughnutController,
	Filler,
	LinearScale,
	LineController,
	LineElement,
	PointElement,
	Tooltip
} from 'chart.js';

Chart.register(
	ArcElement,
	CategoryScale,
	DoughnutController,
	Filler,
	LinearScale,
	LineController,
	LineElement,
	PointElement,
	Tooltip
);

const FALLBACK_PALETTE = ['#1d4ed8', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#475569'];

const PERFORMANCE_SERIES_COLORS: Record<string, string> = {
	PORTFOLIO: '#1d4ed8',
	CDI: '#0d9488',
	IPCA: '#d97706',
	SELIC: '#0284c7',
	IBOV: '#7c3aed',
	IFIX: '#db2777',
	IVVB11: '#475569'
};

const INDEXER_COLORS: Record<string, string> = {
	IPCA_PLUS: '#1d4ed8',
	CDI_PCT: '#0d9488',
	PRE: '#d97706',
	CDI_PLUS: '#7c3aed',
	SELIC_PLUS: '#0284c7',
	RENDA_FIXA: '#1d4ed8',
	FII: '#0d9488',
	ETF: '#7c3aed',
	FUNDO: '#d97706',
	ACAO: '#0284c7'
};

export { Chart };

/**
 * Resolve a consistent hex color for an allocation slice key (with index fallback).
 */
export function getAllocationSliceColor(key: string, index: number): string {
	return INDEXER_COLORS[key] ?? FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

/**
 * Resolve a consistent hex color for a performance chart series key.
 */
export function getPerformanceSeriesColor(key: string): string {
	return PERFORMANCE_SERIES_COLORS[key] ?? '#475569';
}

/**
 * Create a shallow clone of `ChartData` with cloned dataset objects so Chart.js owns mutable references.
 */
export function cloneChartData<TType extends ChartType>(data: ChartData<TType>): ChartData<TType> {
	return {
		...data,
		datasets: data.datasets.map((dataset) => ({ ...dataset }))
	};
}

/**
 * Sync incoming `ChartData` into an existing Chart.js `data` object in place.
 * Preserves existing dataset object references so Chart.js keeps dataset controllers alive across updates.
 */
export function syncChartData<TType extends ChartType>(
	target: ChartData<TType>,
	next: ChartData<TType>
): void {
	target.labels = next.labels;

	const existing = target.datasets;
	const incoming = next.datasets;

	for (let i = 0; i < incoming.length; i++) {
		const source = incoming[i];
		if (i < existing.length) {
			// Mutate in place because Chart.js matches dataset references to existing controllers
			const current = existing[i];
			for (const key of Object.keys(current)) {
				if (!key.startsWith('_') && !Object.hasOwn(source, key)) {
					Reflect.deleteProperty(current, key);
				}
			}
			Object.assign(current, source);
		} else {
			existing.push({ ...source });
		}
	}

	if (existing.length > incoming.length) {
		existing.splice(incoming.length);
	}
}
