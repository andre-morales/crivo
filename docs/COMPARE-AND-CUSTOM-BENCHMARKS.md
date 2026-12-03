# Comparison Page, Custom Benchmarks & Composable Asset Filter Plan

## Goal

Give users a dedicated **Comparador** (`/compare`) view to evaluate either their whole portfolio or any filtered slice of it (for example, only `CRI + CRA`, or only `IPCA+` Renda Fixa) against both built-in and user-defined market benchmarks (such as `IMAB11.SA` and `B5P211.SA`) in two complementary views:

1. **Patrimônio (R$) — Shadow Portfolio ("E se..."):** Money-weighted comparison showing actual R$ wealth growth (including aporte jumps), net cumulative capital invested ("Total aportado"), and what each benchmark would be worth today had every real portfolio cash flow been invested in it instead.
2. **Rentabilidade (%) — TWR (Cota da Carteira):** Time-weighted cumulative percentage return comparison across all built-in and custom benchmarks.

At the same time, extract a reusable, multi-select **composable asset filter** (`AssetFilterBar`) usable across `/compare`, `/assets`, and future pages.

---

## Locked-In Design Decisions

- **Two-layer benchmark model (unified `market_benchmarks`):**
  1. Built-in BCB macro rates (`CDI`, `IPCA`, `SELIC`) in `src/lib/finance/benchmarks.ts`.
  2. Tenant-scoped `market_benchmarks` table (`user_id`, `symbol`), seeded with `^BVSP`, `XFIX11.SA`, and `IVVB11.SA` via migrations `0011` / `0012` and on `registerUser`. Symbols serve directly as display labels (`label = symbol`).
- **Home Dashboard (`PerformanceChartCard.svelte`):** Displays BCB rates plus the user's `ui_state` key `'dashboard.marketBenchmarks'` (defaulting to `['^BVSP', 'XFIX11.SA', 'IVVB11.SA']`), filtered against `market_benchmarks` so deleted symbols vanish cleanly without needing DB UI flags.
- **Branded `MarketBenchmarkId` in pure finance layer:** `MarketBenchmarkId = string & { readonly [marketBenchmarkIdBrand]: true }` in `src/lib/finance/benchmarks.ts`, constructed via `toMarketBenchmarkId(raw: string)` (validating non-whitespace printable ASCII and normalizing trim + uppercase), applied directly at DB (`$type<MarketBenchmarkId>()`) and Zod UI-state/form boundaries.
- **Minimal market benchmark form:** Managed directly on `/compare` via a compact toggleable panel/drawer with just **Símbolo** (`symbol`, e.g. `IMAB11.SA`, `^GSPC`, validated with `/^\S+$/` and normalized via `.trim().toUpperCase()`). Always use `adjClose` (which already falls back to `close` in `src/lib/server/yahoo/client.ts` when `adjclose` is absent).
- **Sync ownership & tenant isolation:** Adding a custom benchmark auto-syncs the symbol immediately (rejecting if the provider returns no quotes and cache is empty). Manual re-syncing stays exclusively in `/settings` (`Dados de mercado → Sincronizar dados de mercado`) for now; Settings' unified cache table automatically displays custom benchmarks with the `Benchmark` badge. Extract a tenant-scoped `queryUserEarliestTxDate(ctx)` helper in `src/lib/server/quotes/sync.ts` (joining `transactions` with `assets` filtered by `ctx.userId`) so both `listSyncTargets` and `createCustomBenchmark` stay strictly tenant-isolated.
- **Shadow Portfolio timeframe semantics:** Selecting shorter timeframes (`1M`, `3M`, `6M`, `YTD`, `1A`) slices the cumulative R$ history computed from `Tudo` (so `Patrimônio final (R$)` stays consistent regardless of zoom).
- **Exact Shadow Portfolio shortfall accounting:** When replaying withdrawals (`cashOut`) into a shadow benchmark, track `actualOut = min(shadowBeforeOut, cashOut)` per day so each benchmark reports its exact `shadowProfit = shadowFinal + totalActualOut - totalCashIn`. In the summary table, `Carteira vs. Índice` compares `portfolioProfit - benchProfit` so matured/redeemed slices remain exact even when a benchmark underperforms and hits zero before full withdrawal.
- **Composable filter interaction:** Multi-select everywhere (`Classe`, RF `Tipo`, RF `Indexador`), with `Todos` / `Limpar filtros` clearing the selection. Progressive disclosure reveals RF sub-filters when `Renda Fixa` is active (or RF sub-filters are present in the URL).
- **Estimated coverage & empty states:** Surface `~` estimated markers and a concise footnote whenever any active external benchmark has partial coverage (e.g., late-starting ETFs like `B5P211.SA`), not only IPCA. Distinguish `matchedAssetCount === 0` (_"Nenhum ativo corresponde aos filtros selecionados"_) from `< 2` days of transaction history on `/compare`, and prune deleted/stale IDs before `saveUiState('compare.benchmarks', ...)`.
- **Gross vs. Net for Shadow Portfolio:** Shadow benchmarks are computed gross (no per-ETF tax rules invented). In `Bruto` mode, shadow cash-outs use `cashOutGross`; in `Líquido` mode, shadow cash-outs use `cashOutNet` (matching the net cash actually leaving the portfolio) with a brief UI footnote noting that benchmark lines are pre-tax.

---

## Architecture & Module-by-Module Spec

### Phase 1: Branded `MarketBenchmarkId` & Custom Benchmarks Schema

1. **Database migration (`drizzle/0010_add_custom_benchmarks.sql` + `drizzle/meta/_journal.json`):**
   - Create `custom_benchmarks`:
     - `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
     - `symbol TEXT NOT NULL`
     - `label TEXT NOT NULL`
     - Composite primary key `(user_id, symbol)`.
   - Register idx `10` in `drizzle/meta/_journal.json`.

2. **Drizzle schema (`src/lib/server/db/schema.ts`):**
   - Remove the unused `MARKET_BENCHMARK_IDS` / `MarketBenchmarkId` export from `schema.ts`.
   - Add `customBenchmarks` Drizzle table definition.

3. **Branded benchmark IDs (`src/lib/finance/benchmarks.ts`) & `MarketData` (`src/lib/finance/market-data.ts`):**
   - Define `BuiltinMarketBenchmarkId = 'IBOV' | 'IFIX' | 'IVVB11'`, `CustomMarketBenchmarkId = string & { readonly __brand: 'CustomMarketBenchmarkId' }`, `MarketBenchmarkId = BuiltinMarketBenchmarkId | CustomMarketBenchmarkId`, `AvailableBenchmarkId = 'CDI' | 'SELIC' | 'IPCA' | MarketBenchmarkId`, and `toCustomBenchmarkId(id: number): CustomMarketBenchmarkId`.
   - Update `MarketData` in `src/lib/finance/market-data.ts` to store benchmarks in a `ReadonlyMap<MarketBenchmarkId, RateSeries>` and accept `ReadonlyMap<MarketBenchmarkId, SeriesInput>` in its constructor.
   - Update `quotes/sync.ts`, `portfolio/market-data.ts`, and `PerformanceChartCard.svelte` to import `MarketBenchmarkId` from `#lib/finance/benchmarks`.

**Exit criteria:** Migration runs cleanly on fresh and existing SQLite DBs; `customBenchmarks` enforces per-user symbol uniqueness; `MarketBenchmarkId` lives in the pure finance layer with zero DB runtime imports and prevents accidental raw-string mixing.

---

### Phase 2: Custom Benchmarks Sync & MarketData Loading

1. **Quote sync service (`src/lib/server/quotes/sync.ts`):**
   - Extract tenant-scoped `queryUserEarliestTxDate(ctx)` joining `transactions` and `assets` on `ctx.userId`.
   - Update `MARKET_BENCHMARKS` to type `benchmarkId: MarketBenchmarkId`.
   - Export custom benchmark helpers:
     - `listCustomBenchmarks(ctx: UserDb): CustomBenchmarkRecord[]` (ordered by `label`, `symbol`)
     - `createCustomBenchmark(ctx: UserDb, input: { label: string; symbol: string }): Promise<...>`
       - Reject if `(userId, symbol)` already exists or duplicates a built-in benchmark symbol (clear pt-BR error).
       - Run `syncSymbolQuotes(ctx.db, symbol, { isBenchmark: true, earliestTxDate: queryUserEarliestTxDate(ctx) })`.
       - If `!syncResult.ok` (provider error / empty response with no cache), do **not** insert the row and return the sync error.
       - Otherwise insert into `custom_benchmarks` and return `{ ok: true, benchmark, syncResult }`.
     - `deleteCustomBenchmark(ctx: UserDb, symbol: string): boolean` (tenant-scoped delete by normalized symbol; leaves `cached_online_valuations` intact as shared cache).
   - Update `listSyncTargets(ctx: UserDb)`:
     - Include built-in `MARKET_BENCHMARKS` first, then `listCustomBenchmarks(ctx)` (deduplicated by `symbol`, `isBenchmark: true`, `earliestTxDate: queryUserEarliestTxDate(ctx)`), then opted-in online assets (`isBenchmark: false`).
   - Update `syncAssetOnlineQuotes`: mark `isBenchmark` true if `symbol` matches either built-in or user custom benchmarks.

2. **Benchmark wealth-index engine (`src/lib/finance/benchmarks.ts`):**
   - Add optional `isCustom?: boolean` metadata field on `BenchmarkDefinition` / `BenchmarkSeriesResult`.
   - Update `computeBenchmarkSeries(params)`:
     - Accept optional `extraBenchmarks?: readonly BenchmarkDefinition[]`.
     - Iterate `[...BENCHMARK_REGISTRY, ...(extraBenchmarks ?? [])]`; every `EXTERNAL_PRICE` entry runs through `buildPriceLevelBenchmark(def, dates, marketData.getBenchmark(def.id))`.

3. **Server market data provider (`src/lib/server/portfolio/market-data.ts`):**
   - Update `queryBenchmarkPrices(ctx: UserDb)` to load both `MARKET_BENCHMARKS` and `listCustomBenchmarks(ctx)` from `cached_online_valuations`:
     - Built-ins use their configured `useAdjClose` (`false` for `IBOV`, `true` for `IFIX`/`IVVB11`).
     - Custom benchmarks use `adjClosePrice` keyed by `toCustomBenchmarkId(row.symbol)`.
   - Expose `getCustomBenchmarkDefinitions(): BenchmarkDefinition[]` on `MarketDataProvider` (memoized alongside `getAllRates()`) so `compare.ts` can pass `extraBenchmarks` into the comparison engine without re-querying.
   - Keep `dashboard.ts` calling `calculatePortfolioPerformance` **without** `extraBenchmarks` so the Home Dashboard remains untouched.

**Exit criteria:** Adding `IMAB11.SA` via `createCustomBenchmark` fetches and caches quotes in `cached_online_valuations` using tenant-scoped earliest tx date, appears in Settings' `Dados de mercado` with the `Benchmark` badge, and computes a valid cumulative wealth-index series via `computeBenchmarkSeries`.

---

### Phase 3: Shadow Portfolio ("E se...") & Comparison Engine

1. **Pure finance engine (`src/lib/finance/performance.ts`):**
   - Factor out the shared daily timeline + cash-flow + valuation accumulation (`accumulatePortfolioDailyTotals`) and downsampling index picker (`computeDownsampleIndices`) so `calculatePortfolioPerformance` and `calculatePortfolioComparison` share the exact same single-pass daily calculation with zero duplication.
   - Add `BenchmarkComparisonSeries`:
     - Extends `BenchmarkSeriesResult` with:
       - `shadowGrossValues: Decimal[]` (shadow R$ series using `cashIn` and `cashOutGross`)
       - `shadowNetValues: Decimal[]` (shadow R$ series using `cashIn` and `cashOutNet`)
       - `shadowGrossProfit: Decimal | null` (`shadowFinal + totalActualOutGross - totalCashIn`)
       - `shadowNetProfit: Decimal | null` (`shadowFinal + totalActualOutNet - totalCashIn`)
   - Add `PortfolioComparisonSeries`:
     - `dates: IsoDate[]`
     - `curveGrossLevels`, `curveNetLevels`, `marketGrossLevels`, `marketNetLevels`: `Decimal[]` (TWR)
     - `curveGrossValues`, `curveNetValues`, `marketGrossValues`, `marketNetValues`: `Decimal[]` (actual R$ wealth)
     - `cumulativeInvestedGross`: `Decimal[]` (running `sum(cashIn - cashOutGross)`)
     - `cumulativeInvestedNet`: `Decimal[]` (running `sum(cashIn - cashOutNet)`)
     - `hasMarketData: boolean`
     - `isPortfolioEstimated: boolean`
     - `benchmarks: BenchmarkComparisonSeries[]`
   - Implement `computeShadowPortfolioValues(benchLevels, cashIn, cashOut)` on the **full** daily timeline _before_ downsampling:
     - Day 0: `beforeOut = cashIn[0]`, `actualOut = Decimal.min(beforeOut, cashOut[0])`, `shadow[0] = beforeOut.minus(actualOut)`.
     - Day `i > 0`:
       - `factor = benchLevels[i - 1].gt(ZERO) ? benchLevels[i].div(benchLevels[i - 1]) : ONE`
       - `beforeOut = shadow[i - 1].times(factor).plus(cashIn[i])`
       - `actualOut = Decimal.min(beforeOut, cashOut[i])`
       - `shadow[i] = beforeOut.minus(actualOut)`
     - Track `totalCashIn` and `totalActualOut` to compute exact `profit = shadow[last].plus(totalActualOut).minus(totalCashIn)`.
     - If `!hasData`, `shadowGrossValues = []`, `shadowNetValues = []`, and profits are `null`.
   - Implement `computeCumulativeNetInvested(cashIn, cashOut): Decimal[]` on the full timeline before downsampling.
   - Downsample all arrays using `computeDownsampleIndices`, while keeping `shadowGrossProfit` / `shadowNetProfit` computed from the full timeline.
   - Export `calculatePortfolioComparison(params: { assets, asOfDate, marketData?, extraBenchmarks? }): PortfolioComparisonSeries | null`.

2. **Unit tests (`src/lib/finance/performance.test.ts`):**
   - Test Shadow Portfolio exact math: single buy, multiple staggered buys (jumping on aporte dates), partial sell + dividend withdrawal, over-withdrawal clamping + exact `shadowProfit` shortfall accounting, missing benchmark data, and exact profit identity (`finalValue - cumulativeInvested`).
   - Test `computeBenchmarkSeries` with custom `extraBenchmarks` (`MarketBenchmarkId`).

**Exit criteria:** Shadow Portfolio math is verified with exact `Decimal` unit tests across single/multi-aporte, withdrawal, and over-withdrawal scenarios, with zero duplication between TWR and Comparison engines.

---

### Phase 4: Composable Asset Filter (`AssetFilterBar`)

1. **Filter utilities (`src/lib/utils/asset-filter.ts`):**
   - Types:
     - `AssetFilter = { assetClasses: AssetClass[]; rfTypes: RfType[]; indexers: Indexer[] }`
     - `FilterableAsset = { assetClass: AssetClass; rfType: RfType | null; indexer: Indexer | null }`
     - `AssetFilterFacets = { assetClasses: Array<{ value: AssetClass; count: number }>; rfTypes: Array<{ value: RfType; count: number }>; indexers: Array<{ value: Indexer; count: number }> }`
   - Pure functions:
     - `EMPTY_ASSET_FILTER`: `{ assetClasses: [], rfTypes: [], indexers: [] }`
     - `isAssetFilterEmpty(filter)`: boolean
     - `hasRfSubFilters(filter)`: `filter.rfTypes.length > 0 || filter.indexers.length > 0`
     - `matchesAssetFilter(item: FilterableAsset, filter: AssetFilter): boolean`:
       - If `assetClasses.length > 0` and `!assetClasses.includes(item.assetClass)` → `false`.
       - When `rfTypes` or `indexers` are active: if `item.assetClass === 'RENDA_FIXA'`, require `item.rfType` / `item.indexer` to match; if _no_ `assetClasses` are selected, also require `item.assetClass === 'RENDA_FIXA'`; if non-RF classes are also selected in `assetClasses`, non-RF items remain included.
     - `deriveAssetFilterFacets(items: readonly FilterableAsset[]): AssetFilterFacets` (preserves canonical enum order, omits zero-count options).
     - `parseAssetFilterParams(searchParams: URLSearchParams): AssetFilter` (ignores invalid enum values safely).
     - `serializeAssetFilterParams(filter: AssetFilter): URLSearchParams`.
   - Unit tests in `src/lib/utils/asset-filter.test.ts`.

2. **Reusable component (`src/lib/components/AssetFilterBar.svelte`):**
   - Props: `facets`, `value`, `totalCount`, `filteredCount`, `onChange`.
   - **Row 1:** `Todos (N)` pill + multi-select pills for each class in `facets.assetClasses`.
   - **Row 2 (progressive disclosure):** Shown when `value.assetClasses.includes('RENDA_FIXA')` or `hasRfSubFilters(value)` (and at least one RF facet exists). Contains `Tipo:` and `Indexador:` multi-select pills. Deselecting `RENDA_FIXA` clears `rfTypes` and `indexers`.
   - Subtle `Limpar filtros` text button + `Mostrando X de Y ativos` indicator when any filter is active.

3. **Adopt in `/assets` (`src/routes/assets/+page.svelte`):**
   - Replace the single-select `selectedFilterClass` pill bar with `AssetFilterBar`, computing `facets` from `data.assets` and filtering with `matchesAssetFilter`.

**Exit criteria:** Multi-select filtering works cleanly on `/assets` (including RF `Tipo` and `Indexador` progressive disclosure) and serializes/deserializes cleanly via URLSearchParams for `/compare`.

---

### Phase 5: Shared Extractions, `/compare` Route, Chart & Summary Table

1. **Shared UI & chart extractions (before building `/compare`):**
   - `src/lib/utils/performance-chart.ts`: Extract shared `Timeframe`, `TaxBasis`, `TIMEFRAME_OPTIONS`, `BENCHMARK_DASHES`, `resolveWindowStartIndex`, `rebaseToPeriodReturns`, `formatAxisDate`, `formatMonthYear`, and base `ChartOptions<'line'>` factory from `PerformanceChartCard.svelte`, parameterized for `%` vs. `R$` y-axis formatting.
   - `src/styles/primitives.css`: Promote `.legend-chip*`, `.dot`, and `.estimated-mark` classes so both `PerformanceChartCard.svelte` and `ComparisonChartCard.svelte` share them cleanly (using SVG circle `fill={getPerformanceSeriesColor(...)}` for dynamic dot colors without inline CSS).
   - `src/lib/components/PopoverMenu.svelte`: Extract the dropdown trigger, outside-click/Escape `<svelte:window>` listener, and floating menu shell from `ColumnPicker.svelte` using Svelte 5 `{@render trigger()}` / `{@render children()}` snippets; refactor `ColumnPicker.svelte` to wrap it and reuse it for the `/compare` benchmark picker.
   - `src/lib/server/portfolio/loader.ts`: Move `toPerformanceAssetInput` from `dashboard.ts` into `loader.ts` so `dashboard.ts` and `compare.ts` share it.

2. **Chart palette (`src/lib/utils/chart.ts`):**
   - `getPerformanceSeriesColor(key: string, fallbackIndex = 0): string` uses `PERFORMANCE_SERIES_COLORS` plus the extended fallback palette.
   - Export a muted color/dash constant for the `Total aportado` baseline.

3. **UI state persistence (`src/lib/utils/ui-state.ts`):**
   - Add `'compare.benchmarks'` key with Zod schema `z.array(z.string().min(1).max(64)).max(30)` and default `['CDI', 'IPCA']`. Prune deleted/unknown IDs before persisting on toggle.

4. **Validation schemas (`src/routes/compare/schemas.ts`) & Server loader (`src/lib/server/portfolio/compare.ts`):**
   - `src/routes/compare/schemas.ts`: `marketBenchmarkFormSchema` (`symbol`: trimmed 1–32 chars matching `/^\S+$/`, normalized uppercase) and `parseDeleteMarketBenchmarkForm(formData)` (`symbol`: normalized uppercase).
   - `src/lib/server/portfolio/compare.ts`: `getPortfolioComparison(ctx, filter, asOfDate)` deriving `facets` from all evaluated assets, filtering with `matchesAssetFilter`, and calling `calculatePortfolioComparison` with `marketBenchmarks: marketProvider.getMarketBenchmarkDefinitions()`.

5. **Route (`src/routes/compare/+page.server.ts`, `+page.svelte`, `+layout.svelte`):**
   - Add `Comparador` (`/compare`) link to `+layout.svelte` right after `Dashboard`.
   - `load`: parses `AssetFilter` from `url.searchParams`, reads `compare.benchmarks` from `getUiState`, calls `getPortfolioComparison`.
   - `actions`: `addBenchmark` and `deleteBenchmark`.
   - Distinct empty states for `matchedAssetCount === 0` vs. `< 2` days of transaction history.
   - Toggleable `+ Benchmark` header drawer for adding (`Símbolo`, `Adicionar e sincronizar`) and removing market benchmarks.

6. **Comparison chart & table component (`src/lib/components/ComparisonChartCard.svelte`):**
   - Controls: `Patrimônio (R$)` | `Rentabilidade (%)`, `Na Curva` | `A Mercado`, `Bruto` | `Líquido`, `1M | 3M | 6M | YTD | 1A | Tudo`, active benchmark chips + `Benchmarks (N)` `PopoverMenu`, and `Total aportado` toggle.
   - **`Patrimônio (R$)` mode:** Slices cumulative R$ arrays `[startIdx..end]`, plots `Sua carteira`, optional `Total aportado`, and enabled benchmarks' `shadowGrossValues` / `shadowNetValues`.
   - **`Rentabilidade (%)` mode:** Rebases TWR `levels` from `startIdx` to `0%`.
   - Surface `~` marker + concise footnote whenever any active benchmark (IPCA or external) has `isEstimated`.
   - **Summary Comparison Table:** `Série` | `Patrimônio final` | `Resultado (R$)` | `Carteira vs. Índice` | `Rentabilidade (%)` using exact `shadowProfit` and `portfolioProfit - benchProfit`.

7. **Docs & Verification:**
   - Update `docs/ARCHITECTURE.md` and `docs/FUTURE-IDEAS.md`.
   - Add integration tests (`tests/quotes/custom-benchmarks.test.ts`, `tests/portfolio/compare.test.ts`).
   - Run full verification suite (`prettier`, `eslint .`, `knip`, `jscpd`, `vitest run`, `svelte-check`, `vite build`).
