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

const EXTENDED_SERIES_PALETTE = [
	'#059669',
	'#ea580c',
	'#4f46e5',
	'#be185d',
	'#0891b2',
	'#65a30d',
	'#9333ea',
	'#b45309'
];

const PERFORMANCE_SERIES_COLORS: Record<string, string> = {
	PORTFOLIO: '#1d4ed8',
	TOTAL_INVESTED: '#64748b',
	CDI: '#0d9488',
	IPCA: '#d97706',
	SELIC: '#0284c7',
	'^BVSP': '#7c3aed',
	'XFIX11.SA': '#db2777',
	'IVVB11.SA': '#475569'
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
 * Compute a deterministic unsigned 32-bit FNV-1a hash for a palette key.
 */
function hashColorKey(key: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < key.length; i++) {
		hash ^= key.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/**
 * Resolve a consistent hex color for an allocation slice key (pinned domain keys
 * or deterministic hash fallback).
 */
export function getAllocationSliceColor(key: string): string {
	return INDEXER_COLORS[key] ?? FALLBACK_PALETTE[hashColorKey(key) % FALLBACK_PALETTE.length];
}

/**
 * Resolve a consistent hex color for a performance chart series key (pinned domain keys
 * or deterministic hash fallback).
 */
export function getPerformanceSeriesColor(key: string): string {
	return (
		PERFORMANCE_SERIES_COLORS[key] ??
		EXTENDED_SERIES_PALETTE[hashColorKey(key) % EXTENDED_SERIES_PALETTE.length]
	);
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
