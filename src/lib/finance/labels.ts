import type { Indexer, RfType, TaxRegime, TransactionType } from '#lib/server/db/schema';
import { formatPercent, type DecimalInput } from './decimal';

export const SUPPORTED_CURVE_INDEXERS = ['PRE', 'CDI_PCT', 'IPCA_PLUS'] as const;
export type SupportedCurveIndexer = (typeof SUPPORTED_CURVE_INDEXERS)[number];

export const RF_TRANSACTION_TYPES = ['BUY', 'COUPON', 'AMORTIZATION', 'SELL', 'MATURITY'] as const;
export type RfTransactionType = (typeof RF_TRANSACTION_TYPES)[number];

export const RF_TYPE_LABELS: Record<RfType, string> = {
	CDB: 'CDB',
	LCI: 'LCI',
	LCA: 'LCA',
	CRI: 'CRI',
	CRA: 'CRA',
	TESOURO_SELIC: 'Tesouro Selic',
	TESOURO_PREFIXADO: 'Tesouro Prefixado',
	TESOURO_IPCA: 'Tesouro IPCA+',
	DEBENTURE: 'Debênture',
	DEBENTURE_INCENTIVADA: 'Debênture Incentivada'
};

export const RF_TYPE_OPTIONS = Object.keys(RF_TYPE_LABELS) as RfType[];

/**
 * Compact labels for tight table badges (renames Tesouro -> NTN to keep Tipo/Taxa on one line).
 */
export const RF_TYPE_SHORT_LABELS: Record<RfType, string> = {
	CDB: 'CDB',
	LCI: 'LCI',
	LCA: 'LCA',
	CRI: 'CRI',
	CRA: 'CRA',
	TESOURO_SELIC: 'NTN',
	TESOURO_PREFIXADO: 'NTN',
	TESOURO_IPCA: 'NTN',
	DEBENTURE: 'DEB',
	DEBENTURE_INCENTIVADA: 'DEB'
};

export const INDEXER_LABELS: Record<Indexer, string> = {
	PRE: 'Prefixado',
	CDI_PCT: '% do CDI',
	CDI_PLUS: 'CDI +',
	IPCA_PLUS: 'IPCA +',
	SELIC_PLUS: 'Selic +'
};

export const TAX_REGIME_LABELS: Record<TaxRegime, string> = {
	EXEMPT: 'Isento de IR',
	REGRESSIVE_RF: 'IR Regressivo (RF)',
	EQUITY: 'Renda Variável',
	FII: 'FII',
	FUND_LONG: 'Fundo Longo Prazo',
	FUND_SHORT: 'Fundo Curto Prazo'
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
	BUY: 'Compra',
	SELL: 'Venda',
	AMORTIZATION: 'Amortização',
	COUPON: 'Cupom',
	DIVIDEND: 'Dividendo',
	JCP: 'JCP',
	MATURITY: 'Vencimento',
	SPLIT: 'Desdobramento',
	COME_COTAS: 'Come-Cotas'
};

export const IPCA_ANNIVERSARY_HELP =
	'Dia do mês em que vira o ciclo do IPCA. O IPCA mensal é apropriado pro-rata nos dias úteis entre (aniversário M, aniversário M+1]. Padrão: dia 15 para Tesouro IPCA+/CRA/CRI/Debêntures; dia da compra para CDBs IPCA+. Deixe vazio para usar mês-calendário.';

export const IPCA_LAG_HELP =
	'Quantos meses voltar ao consultar o IPCA do período. Com dia de aniversário preenchido, o padrão é 0 (período iniciado no mês M usa o IPCA de M). Sem aniversário (mês-calendário), o padrão é 1. Alguns CRIs/CRAs têm defasagem contratual de 1 ou 2 meses.';

const EXEMPT_RF_TYPES = new Set<RfType>(['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA']);
const DAY_15_ANNIVERSARY_RF_TYPES = new Set<RfType>([
	'TESOURO_IPCA',
	'CRI',
	'CRA',
	'DEBENTURE',
	'DEBENTURE_INCENTIVADA'
]);

/**
 * Return the default Brazilian tax regime for a given Renda Fixa instrument type.
 */
export function defaultTaxRegimeForRfType(rfType: RfType): TaxRegime {
	return EXEMPT_RF_TYPES.has(rfType) ? 'EXEMPT' : 'REGRESSIVE_RF';
}

/**
 * Return the default IPCA anniversary day (1..31) for a Renda Fixa type and indexer.
 * NTN-B (Tesouro IPCA+), CRIs, CRAs, and Debêntures follow ANBIMA's day-15 VNA cycle.
 */
export function defaultAnniversaryDayForRfType(rfType: RfType, indexer: Indexer): number | null {
	if (indexer !== 'IPCA_PLUS') return null;
	return DAY_15_ANNIVERSARY_RF_TYPES.has(rfType) ? 15 : null;
}

/**
 * Return the default inflation index lag (in months) for a given indexer and optional anniversary day.
 * When an anniversary day is configured, lag defaults to 0 because `(ann(M), ann(M+1)]` uses month M's IPCA.
 */
export function defaultIndexLagForIndexer(
	indexer: Indexer,
	anniversaryDay?: number | null
): number {
	if (indexer !== 'IPCA_PLUS') return 0;
	return anniversaryDay ? 0 : 1;
}

/**
 * Format a fixed-income indexer and decimal-fraction rate into human-readable pt-BR notation
 * (e.g. PRE 0.125 -> "12,50% a.a.", CDI_PCT 1.1 -> "110,00% CDI", IPCA_PLUS 0.065 -> "IPCA + 6,50% a.a.").
 */
export function formatIndexerRate(indexer: Indexer, rateFraction: DecimalInput): string {
	const pct = formatPercent(rateFraction, 2);
	switch (indexer) {
		case 'PRE':
			return `${pct} a.a.`;
		case 'CDI_PCT':
			return `${pct} CDI`;
		case 'CDI_PLUS':
			return `CDI + ${pct} a.a.`;
		case 'IPCA_PLUS':
			return `IPCA + ${pct} a.a.`;
		case 'SELIC_PLUS':
			return `Selic + ${pct} a.a.`;
	}
}
