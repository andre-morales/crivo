/**
 * Pure domain enum constants, union types, and branded identifiers shared across
 * finance engines, database schema, server services, and UI components.
 */

export const ASSET_CLASSES = ['RENDA_FIXA', 'FII', 'ACAO', 'ETF', 'FUNDO'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const RF_TYPES = [
	'CDB',
	'LCI',
	'LCA',
	'CRI',
	'CRA',
	'TESOURO',
	'DEBENTURE',
	'DEBENTURE_INCENTIVADA'
] as const;
export type RfType = (typeof RF_TYPES)[number];

export const TAX_REGIMES = [
	'EXEMPT',
	'REGRESSIVE_RF',
	'EQUITY',
	'FII',
	'FUND_LONG',
	'FUND_SHORT'
] as const;
export type TaxRegime = (typeof TAX_REGIMES)[number];

export const INDEXERS = ['PRE', 'CDI_PCT', 'CDI_PLUS', 'IPCA_PLUS', 'SELIC_PLUS'] as const;
export type Indexer = (typeof INDEXERS)[number];

export const TRANSACTION_TYPES = [
	'BUY',
	'SELL',
	'AMORTIZATION',
	'COUPON',
	'DIVIDEND',
	'JCP',
	'MATURITY',
	'SPLIT',
	'COME_COTAS'
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const INDEX_NAMES = ['CDI', 'SELIC', 'IPCA'] as const;
export type IndexName = (typeof INDEX_NAMES)[number];

declare const marketBenchmarkIdBrand: unique symbol;
export type MarketBenchmarkId = string & {
	readonly [marketBenchmarkIdBrand]: true;
};
