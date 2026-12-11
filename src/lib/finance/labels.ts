import type Decimal from 'decimal.js';
import { parseIsoDate } from '#lib/utils/date';
import { formatPercent } from '#lib/utils/decimal';
import type { AssetClass, Indexer, RfType, TaxRegime, TransactionType } from './interfaces';

export const SUPPORTED_CURVE_INDEXERS = [
	'PRE',
	'CDI_PCT',
	'CDI_PLUS',
	'SELIC_PLUS',
	'IPCA_PLUS'
] as const;
export type SupportedCurveIndexer = (typeof SUPPORTED_CURVE_INDEXERS)[number];

export const ASSET_CLASS_OPTIONS = ['RENDA_FIXA', 'FII', 'ETF', 'FUNDO', 'ACAO'] as const;

const RF_TRANSACTION_TYPES = ['BUY', 'COUPON', 'AMORTIZATION', 'SELL', 'MATURITY'] as const;

export const TRANSACTION_TYPES_BY_ASSET_CLASS: Record<AssetClass, readonly TransactionType[]> = {
	RENDA_FIXA: RF_TRANSACTION_TYPES,
	FII: ['BUY', 'SELL', 'DIVIDEND', 'AMORTIZATION', 'SPLIT'],
	ETF: ['BUY', 'SELL', 'DIVIDEND', 'AMORTIZATION', 'SPLIT'],
	FUNDO: ['BUY', 'SELL', 'COME_COTAS', 'AMORTIZATION', 'DIVIDEND'],
	ACAO: ['BUY', 'SELL', 'DIVIDEND', 'JCP', 'AMORTIZATION', 'SPLIT']
};

export const TAX_REGIMES_BY_ASSET_CLASS: Record<AssetClass, readonly TaxRegime[]> = {
	RENDA_FIXA: ['EXEMPT', 'REGRESSIVE_RF'],
	FII: ['FII', 'EXEMPT'],
	ETF: ['EQUITY', 'EXEMPT'],
	FUNDO: ['FUND_LONG', 'FUND_SHORT', 'EQUITY', 'EXEMPT'],
	ACAO: ['EQUITY', 'EXEMPT']
};

export const RF_TYPE_LABELS: Record<RfType, string> = {
	CDB: 'CDB',
	LCI: 'LCI',
	LCA: 'LCA',
	CRI: 'CRI',
	CRA: 'CRA',
	TESOURO: 'Tesouro',
	DEBENTURE: 'Debênture',
	DEBENTURE_INCENTIVADA: 'Debênture Incentivada'
};

export const RF_TYPE_OPTIONS = Object.keys(RF_TYPE_LABELS) as RfType[];

/**
 * Compact labels for tight table badges to keep Tipo/Taxa on one line.
 */
export const RF_TYPE_SHORT_LABELS: Record<RfType, string> = {
	CDB: 'CDB',
	LCI: 'LCI',
	LCA: 'LCA',
	CRI: 'CRI',
	CRA: 'CRA',
	TESOURO: 'Tesouro',
	DEBENTURE: 'Deb',
	DEBENTURE_INCENTIVADA: 'Deb'
};

export const INDEXER_LABELS: Record<Indexer, string> = {
	PRE: 'Prefixado',
	CDI_PCT: '% do CDI',
	CDI_PLUS: 'CDI +',
	IPCA_PLUS: 'IPCA +',
	SELIC_PLUS: 'Selic +'
};

export const INDEXER_OPTIONS = Object.keys(INDEXER_LABELS) as Indexer[];

export const TAX_REGIME_LABELS: Record<TaxRegime, string> = {
	EXEMPT: 'Isento de IR',
	REGRESSIVE_RF: 'IR Regressivo (RF)',
	EQUITY: 'Renda Variável',
	FII: 'FII',
	FUND_LONG: 'Fundo Longo Prazo',
	FUND_SHORT: 'Fundo Curto Prazo'
};

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
	RENDA_FIXA: 'Renda Fixa',
	FII: 'FIIs',
	ACAO: 'Ações',
	ETF: 'ETFs',
	FUNDO: 'Fundos'
};

export const MATURITY_BUCKETS = [
	'OVERDUE',
	'UP_TO_1Y',
	'1Y_TO_3Y',
	'3Y_TO_5Y',
	'OVER_5Y',
	'NO_MATURITY'
] as const;
export type MaturityBucket = (typeof MATURITY_BUCKETS)[number];

export const MATURITY_BUCKET_LABELS: Record<MaturityBucket, string> = {
	OVERDUE: 'Vencidos',
	UP_TO_1Y: 'Até 1 ano',
	'1Y_TO_3Y': '1 a 3 anos',
	'3Y_TO_5Y': '3 a 5 anos',
	OVER_5Y: 'Acima de 5 anos',
	NO_MATURITY: 'Sem vencimento'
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

const EXEMPT_RF_TYPES = new Set<RfType>(['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA']);
const SAFE_RF_TYPES = new Set<RfType>(['CDB', 'LCI', 'LCA', 'TESOURO']);
const DAY_15_ANNIVERSARY_RF_TYPES = new Set<RfType>([
	'TESOURO',
	'CRI',
	'CRA',
	'DEBENTURE',
	'DEBENTURE_INCENTIVADA'
]);
const BUY_DATE_ANNIVERSARY_RF_TYPES = new Set<RfType>(['CDB', 'LCI', 'LCA']);

/**
 * Minimal asset classification and rate fields used to render compact class/type/rate labels.
 */
export interface AssetTypeSummary {
	assetClass: AssetClass;
	rfType: RfType | null;
	indexer: Indexer | null;
	rate: Decimal | null;
}

export interface ResolvedAnniversaryConfig {
	anniversaryDay: number | null;
	useLotDateAnniversary: boolean;
	source: 'MANUAL' | 'TYPE_DEFAULT' | 'ISSUE_DATE' | 'LOT_DATE' | 'CALENDAR';
}

/**
 * Return the default Brazilian tax regime for a given Renda Fixa instrument type.
 */
export function defaultTaxRegimeForRfType(rfType: RfType): TaxRegime {
	return EXEMPT_RF_TYPES.has(rfType) ? 'EXEMPT' : 'REGRESSIVE_RF';
}

/**
 * Return the default Brazilian tax regime for any asset class (and optional RF subtype).
 */
export function defaultTaxRegimeForAssetClass(
	assetClass: AssetClass,
	rfType?: RfType | null
): TaxRegime {
	switch (assetClass) {
		case 'RENDA_FIXA':
			return defaultTaxRegimeForRfType(rfType ?? 'CRA');
		case 'FII':
			return 'FII';
		case 'ETF':
		case 'ACAO':
			return 'EQUITY';
		case 'FUNDO':
			return 'FUND_LONG';
	}
}

/**
 * Return true if the asset is backed by Sovereign (Tesouro) or FGC-protected
 * instruments (CDB, LCI, LCA).
 */
export function isProtectedAsset(assetClass: AssetClass, rfType: RfType | null): boolean {
	return assetClass === 'RENDA_FIXA' && rfType !== null && SAFE_RF_TYPES.has(rfType);
}

/**
 * Resolve the effective IPCA anniversary configuration for a Renda Fixa asset:
 * 1. Explicit `anniversaryDayOverride` if provided by the user.
 * 2. Day 15 for Tesouro, CRI, CRA, and Debêntures (ANBIMA VNA convention).
 * 3. `issueDate` day (if set) or per-lot `BUY` date (`useLotDateAnniversary`) for CDB/LCI/LCA.
 * 4. Calendar-month fallback otherwise.
 */
export function resolveAnniversaryConfig(params: {
	rfType: RfType | null;
	indexer: Indexer;
	anniversaryDayOverride: number | null;
	issueDate: string | null;
}): ResolvedAnniversaryConfig {
	const { rfType, indexer, anniversaryDayOverride, issueDate } = params;
	if (indexer !== 'IPCA_PLUS') {
		return { anniversaryDay: null, useLotDateAnniversary: false, source: 'CALENDAR' };
	}
	if (anniversaryDayOverride !== null) {
		return {
			anniversaryDay: anniversaryDayOverride,
			useLotDateAnniversary: false,
			source: 'MANUAL'
		};
	}
	if (rfType && DAY_15_ANNIVERSARY_RF_TYPES.has(rfType)) {
		return { anniversaryDay: 15, useLotDateAnniversary: false, source: 'TYPE_DEFAULT' };
	}
	if (rfType && BUY_DATE_ANNIVERSARY_RF_TYPES.has(rfType)) {
		if (issueDate) {
			return {
				anniversaryDay: parseIsoDate(issueDate).day,
				useLotDateAnniversary: false,
				source: 'ISSUE_DATE'
			};
		}
		return { anniversaryDay: null, useLotDateAnniversary: true, source: 'LOT_DATE' };
	}
	return { anniversaryDay: null, useLotDateAnniversary: false, source: 'CALENDAR' };
}

/**
 * Format a fixed-income indexer and decimal-fraction rate into human-readable pt-BR notation
 * (e.g. PRE 0.125 -> "12,50% a.a.", CDI_PCT 1.1 -> "110,00% CDI", IPCA_PLUS 0.065 -> "IPCA + 6,50% a.a.").
 */
export function formatIndexerRate(indexer: Indexer, rateFraction: Decimal): string {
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

/**
 * Format an asset's class/type and rate into a single compact sortable label
 * (e.g. "CDB 110,00% CDI", "Tesouro IPCA + 6,50% a.a.", "FIIs").
 */
export function formatAssetTypeLabel(item: AssetTypeSummary): string {
	if (item.assetClass === 'RENDA_FIXA') {
		const typeLabel = item.rfType ? RF_TYPE_SHORT_LABELS[item.rfType] : 'RF';
		if (item.indexer && item.rate) {
			return `${typeLabel} ${formatIndexerRate(item.indexer, item.rate)}`;
		}
		return typeLabel;
	}
	return ASSET_CLASS_LABELS[item.assetClass];
}
