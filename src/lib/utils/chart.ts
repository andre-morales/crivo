/**
 * Shared tree-shaken Chart.js registration and palette helpers for Crivo charts.
 */
import { ArcElement, Chart, DoughnutController, Tooltip } from 'chart.js';

Chart.register(ArcElement, DoughnutController, Tooltip);

const FALLBACK_PALETTE = ['#1d4ed8', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#475569'];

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
