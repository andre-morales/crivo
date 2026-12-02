# Crivo — Source Architecture Map

Quick-reference map of every folder and file under `src/`. Consult this before creating new helpers, types, components, or CSS classes so existing utilities are reused or extended rather than duplicated.

Product and implementation plans live in `docs/FUTURE-IDEAS.md` and `docs/YAHOO-ASSET-PRICE-SYNC.md`.

---

## Root & Styling (`src/`, `src/styles/`)

- `src/app.css` — Entry stylesheet importing all `src/styles/*` layers in order.
- `src/app.d.ts` — SvelteKit `App.Locals` type declarations (`user`, `sessionId`).
- `src/app.html` — SvelteKit HTML shell.
- `src/hooks.ts` — SvelteKit universal transport hooks (lossless `Decimal` serialization).
- `src/hooks.server.ts` — Server request hook resolving session cookies and guarding authenticated routes.
- `src/styles/tokens.css` — CSS custom properties (colors, surfaces, borders, radii, semantic status tones).
- `src/styles/base.css` — Global element resets (`box-sizing`, typography, `button { font-family: inherit }`, `.num` tabular numerals, `.muted`, `.num-right`).
- `src/styles/buttons.css` — Button variants (`.btn`, `.btn--filled`, `.btn--outlined`, `.btn--text`, `.btn--danger`, `.btn--sm`).
- `src/styles/forms.css` — Shared form layout & inputs (`.field`, `.input`, `.form-grid`, `.span-2`).
- `src/styles/primitives.css` — Reusable UI primitives (`.card`, `.badge*`, `.table*`, `.alert*`, `.segmented*`, `.pill-group`, `.pill*`, `.stack`, `.page-head`, `.inline-link`, `.kpi-grid`, `.kpi*`).

---

## Pure Finance Engine (`src/lib/finance/`)

Strictly pure TypeScript with zero database or Svelte runtime dependencies.

- `decimal.ts` — `decimal.js` wrapper (`d`, `sum`, `maxZero`, `zeroArray`, `roundMoney`, `ONE`, `ZERO`, `HUNDRED`, BRL/PU/quantity/percent formatters).
- `rates.ts` — Shared ANBIMA 252-day rate conversions (`ANBIMA_BUSINESS_DAYS_PER_YEAR`, `annualToDailyRate`, `annualToMonthlyRate`) and binary-search `RateSeries` class.
- `market-data.ts` — Immutable `MarketData` snapshot container holding pre-indexed BCB `RateSeries`, external benchmark series, and normalized `Decimal` macro assumptions.
- `returns.ts` — Amortization-safe gross/net total return identity (`computePositionReturns`).
- `valuation.ts` — Market valuation snapshot types (`MarketValuationSnapshot`, `PriceSource`), `findLatestValuationOnOrBefore`, and `adjustQuoteForSubsequentSplits`.
- `tax.ts` — Regressive Brazilian IR & come-cotas credit estimator (`estimatePositionTax`, `resolveRegressiveIrRate`, `PositionTaxSummary`).
- `xirr.ts` — 365-day calendar XIRR solver (`calculateXirr`, `buildLedgerCashFlows`, `calculateGrossAndNetXirr`).
- `ledger/core.ts` — Shared ledger transaction types, chronological sorting, disposal quantity resolution, and `sampleAccountSnapshots`.
- `ledger/lot-fifo.ts` — `LotFifoAccount` engine (`replayLotFifoLedger`, `sampleLotFifoOpenLots`) with FIFO lot consumption, amortizations, and come-cotas.
- `ledger/weighted-average.ts` — `WeightedAverageAccount` engine (`replayWeightedAverageLedger`, `sampleWeightedAverageStates`) for Preço Médio Ponderado and splits.
- `benchmarks.ts` — `BENCHMARK_REGISTRY` and cumulative wealth-index builder (`computeBenchmarkSeries`) for `CDI`, `SELIC`, `IPCA`, `IBOV`, `IFIX`, and `IVVB11`.
- `performance.ts` — Portfolio-wide daily Total Return TWR (`calculatePortfolioPerformance`) across all asset classes and benchmarks, with timeline downsampling.
- `portfolio.ts` — Cross-asset portfolio aggregator (`aggregatePortfolio`), consolidated Curva/Mercado KPIs, XIRR, allocation slices, maturity buckets, and safety summary.
- `labels.ts` — Portuguese UI labels, indexer/asset-class options, default tax-regime rules, and IPCA anniversary resolution (`resolveAnniversaryConfig`).
- `fixed-income/calendar.ts` — ANBIMA Brazilian business-day calendar (`isBusinessDay`, `countBusinessDays`, `listBusinessDays`, `businessDaysInMonth`).
- `fixed-income/curve.ts` — ANBIMA 252-day Marcação na Curva engine (`calculateFixedIncomeCurve`) and single-pass daily sampler (`sampleFixedIncomeCurve`).
- `fixed-income/position.ts` — Full Renda Fixa position evaluator (`evaluateFixedIncomePosition`) combining FIFO ledger, curve, market valuation, tax, and XIRR.
- `fixed-income/projection.ts` — Forward-looking Renda Fixa maturity/target-date projection engine (`projectFixedIncomePosition`).
- `funds/position.ts` — Fundo de Investimento position evaluator (`evaluateFundPosition`) with FIFO lots and prepaid come-cotas credits.
- `variable-income/position.ts` — Renda Variável (`FII`, `ETF`, `ACAO`) position evaluator (`evaluateVariableIncomePosition`) using Preço Médio Ponderado and split adjustments.

---

## Server Layer (`src/lib/server/`)

- `auth/password.ts` — Node `crypto` `scrypt` password hashing and timing-safe verification (`hashPassword`, `verifyPassword`).
- `auth/schemas.ts` — Zod validation schemas for login and registration forms (`parseLoginForm`, `parseRegisterForm`).
- `auth/session.ts` — User registration/login, SQLite-backed sliding sessions, cookie helpers, and `requireUserDb`.
- `db/index.ts` — SQLite (`better-sqlite3`) + Drizzle singleton (`getDb`), `UserDb` tenant context, test DB factory (`createDb`), and migration runner (`runMigrations`).
- `db/schema.ts` — Drizzle table definitions (`users`, `sessions`, `brokers`, `assets`, `fixedIncomeTerms`, `transactions`, `manualValuations`, `cachedOnlineValuations`, `indexRates`, `projectionAssumptions`, `uiState`), `decimalText` custom column mapping, and domain enum tuples/types.
- `drizzle/0006_add_yahoo_asset_sync.sql` — Adds the per-asset online sync opt-in flag.
- `drizzle/0007_unique_yahoo_asset_valuations.sql` — Deduplicates and uniquely indexes Yahoo valuations per asset/date.
- `drizzle/0008_rename_online_sync_column.sql` — Renames `yahoo_sync_enabled` to `online_sync_enabled`.
- `drizzle/0009_unify_online_valuations.sql` — Unifies online benchmark & asset quotes into `cached_online_valuations` and renames `market_valuations` to `manual_valuations`.
- `forms.ts` — Zod-based `FormData` parsing & validation primitives (`parseFormSchema`, `safeParseFormSchema`, `positiveInt`, `requiredString`, `optionalString`, `optionalPositiveInt`, `optionalNonNegativeInt`, `requiredDecimal`, `optionalDecimal`, `requiredIsoDate`, `optionalIsoDate`, `requiredEnum`, `isOneOf`).
- `bcb/format.ts` — BCB SGS date-window chunking helper (`buildDateChunks`).
- `bcb/sync.ts` — BCB SGS API sync for `CDI`, `SELIC`, `IPCA` (`syncAllBcbIndices`, `syncBcbIndex`, `getIndexSyncStatus`).
- `yahoo/client.ts` — `yahoo-finance2` driver (`fetchYahooDailySeries`) fetching daily close / adjClose prices.
- `quotes/sync.ts` — Unified symbol-based online quote sync (`syncAllMarketSymbols`, `syncSymbolQuotes`, `syncAssetOnlineQuotes`, `getMarketSyncStatuses`, `getAssetOnlineSyncStatus`, `setAssetOnlineSyncEnabled`) backed by `cached_online_valuations`.
- `portfolio/market-data.ts` — Request-scoped `MarketDataProvider` lazily loading and memoizing BCB rates, tenant assumptions (`getBcbRates`), and Yahoo benchmark prices (`getAllRates`).
- `portfolio/loader.ts` — Shared DB loader & position evaluator (`evaluatePortfolioAssets`, `loadAssetRelations`, row mappers `toTransactionRow`/`toValuationRow`).
- `portfolio/assets.ts` — Asset list builder (`listAllAssets`, `listAssetOptions`), unified detail loader (`getAssetDetail`), and portfolio-wide transaction listing (`listGlobalTransactions`).
- `portfolio/fixed-income.ts` — Renda Fixa detail & projection loader (`getFixedIncomeAssetDetail`).
- `portfolio/dashboard.ts` — Dashboard summary loader (`getPortfolioDashboard`) combining consolidated metrics and TWR performance series.
- `portfolio/settings.ts` — Tenant-scoped CRUD for user brokers and macro projection assumptions (`listBrokers`, `createBroker`, `deleteBroker`, `listProjectionAssumptions`, `saveProjectionAssumptions`).
- `portfolio/schemas/assets.ts` — Zod form schemas for portfolio asset creation and editing (`parseAssetClassForm`, `parseNonRfAssetForm`, `parseFixedIncomeAssetForm`).
- `portfolio/schemas/transactions.ts` — Zod form schema for ledger transactions (`parseTransactionForm`).
- `portfolio/schemas/valuations.ts` — Zod form schema for manual market quotes / PU snapshots (`parseMarketValuationForm`).
- `portfolio/mutations.ts` — Tenant-scoped form-driven CRUD, deletions, and ledger dry-run validation (`createAssetFromForm`, `updateAssetFromForm`, `deleteAsset`, `createTransactionFromForm`, `updateTransactionFromForm`, `deleteTransaction`, `createMarketValuationFromForm`, `deleteMarketValuation`).
- `ui-state.ts` — Tenant-scoped SQLite persistence driver for transient UI state (`getUiState`, `setUiState`).

---

## Shared Utilities (`src/lib/utils/`)

- `date.ts` — Pure UTC ISO date arithmetic (`parseIsoDate`, `formatIsoDate`, `addCalendarDays`, `addMonths`, `calendarDaysBetween`, `isoToBrDate`, `brDateToIso`, `getTodayIsoDate`).
- `chart.ts` — Tree-shaken Chart.js registration (`Chart` with Doughnut + Line controllers/scales), palette helpers (`getAllocationSliceColor`, `getPerformanceSeriesColor`), and in-place data sync helpers (`cloneChartData`, `syncChartData`).
- `sort.ts` — Multi-type table comparison helpers (`compareValues`, `SortKind`).
- `table-sort.svelte.ts` — Svelte 5 runes sortable table controller (`createTableSort`).
- `ui-state.ts` — Shared UI state key registry, Zod schemas, and `saveUiState` client helper (`UI_STATE_SCHEMAS`, `ASSET_TABLE_COLUMNS`, `isUiStateKey`, `saveUiState`).

---

## UI Components (`src/lib/components/`)

- `AllocationCard.svelte` — Progress-bar breakdown card for portfolio allocation slices.
- `AllocationPieCard.svelte` — Chart.js doughnut allocation card with hover/legend breakdown.
- `AssetProjectionCard.svelte` — Renda Fixa forward projection card with custom target date selector.
- `AuthCard.svelte` — Centered authentication card shell for login and registration pages.
- `ChartCanvas.svelte` — Reusable reactive Chart.js `<canvas>` wrapper with split lifecycle (`type`) and in-place `.update()` props (`data`, `options?`).
- `ColumnPicker.svelte` — Reusable dropdown checklist for toggling table column visibility.
- `ConfirmDialog.svelte` — Native `<dialog>` confirmation modal for destructive actions.
- `DateInput.svelte` — Locale-friendly date input component (`DD/MM/YYYY` display with ISO submission).
- `FixedIncomeAssetForm.svelte` — Create/edit form for Renda Fixa asset metadata and terms.
- `FixedIncomePositionView.svelte` — Renda Fixa KPI grid, estimated-curve banner, and open FIFO lots table.
- `HelpTooltip.svelte` — Hover/focus explanation popover for financial concepts.
- `Money.svelte` — Exact BRL currency formatter component (optional `signed` mode).
- `NonRfAssetForm.svelte` — Create/edit form for `FII`, `ETF`, `FUNDO`, and `ACAO` assets.
- `NonRfPositionView.svelte` — Non-RF KPI grid and (for Fundos) open FIFO lots table.
- `Percent.svelte` — Exact percentage formatter component (configurable decimals, `signed`, `suffix`).
- `PerformanceChartCard.svelte` — Interactive TWR line chart (`Bruto | Líquido`, timeframe rebasing, benchmark chips, `% do CDI` badge).
- `SortableTh.svelte` — Sortable `<th>` header button bound to `createTableSort`.
- `TransactionForm.svelte` — Adaptive transaction entry/edit form across all asset classes and event types.

---

## Routes (`src/routes/`)

- `+layout.server.ts` — Exposes authenticated `user` to the layout shell.
- `+layout.svelte` — Top navigation shell (`Dashboard`, `Ativos`, `Lançamentos`, `Configurações`, user badge + logout).
- `+page.server.ts` / `+page.svelte` — Portfolio dashboard (`Na Curva | A Mercado` KPIs, `PerformanceChartCard`, allocation cards, positions table).
- `login/+page.server.ts` / `login/+page.svelte` — Username/password sign-in page.
- `register/+page.server.ts` / `register/+page.svelte` — New user registration page.
- `logout/+page.server.ts` — Session invalidation and cookie-clearing `POST` action.
- `assets/+page.server.ts` / `assets/+page.svelte` — Asset creation drawer, class filter pills, and sortable portfolio asset list.
- `assets/[id]/+page.server.ts` / `assets/[id]/+page.svelte` — Single-asset detail view, edit form, quick transaction & valuation entry, and history tables.
- `ledger/+page.server.ts` / `ledger/+page.svelte` — Global transaction ledger with inline edit and delete actions.
- `settings/+page.server.ts` / `settings/+page.svelte` — BCB & Yahoo Finance sync controls, global projection assumptions, and broker management.
- `settings/schemas.ts` — Zod form schemas for settings actions (`brokerFormSchema`, `assumptionsFormSchema`).
- `api/sync/bcb/+server.ts` — `POST` endpoint triggering BCB index synchronization.
- `api/sync/market/+server.ts` — `POST` endpoint syncing market benchmarks and the current user's online-enabled assets.
- `api/ui-state/+server.ts` — `PUT` endpoint validating and persisting transient UI state entries.
