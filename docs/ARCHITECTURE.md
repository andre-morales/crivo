# Crivo — Source Architecture Map

Quick-reference map of every folder and file under `src/`. Consult this before creating new helpers, types, components, or SCSS classes so existing utilities are reused or extended rather than duplicated.

Design rationale lives in `docs/DESIGN.md`; deferred ideas in `docs/FUTURE-IDEAS.md`.

---

## Project Docs & Agent Rules (`docs/`, `.agents/rules/`)

- `docs/ARCHITECTURE.md` — This file-by-file map.
- `docs/DESIGN.md` — Design rationale (exact decimals, finance layering, monotonic cursors, valuation tracks, multi-user auth, SQLite UI state).
- `docs/FUTURE-IDEAS.md` — Deferred ideas and potential extensions.
- `.agents/rules/code-style.md` — Function ordering, JSDoc, module scope, exports, branded types, language split.
- `.agents/rules/stack.md` — Svelte 5 / SvelteKit 3 / Zod v4 conventions, schema & component placement, persistence choices.
- `.agents/rules/ui.md` — SCSS styling & tokens, CSS primitives vs. `ui/` components, control sizing & placement, selection controls (`SegmentedControl` vs. `.pill` vs. `ToggleSwitch`), feedback (`Callout` vs. Toast), a11y scope.
- `.agents/rules/finance-domain.md` — Decimal math, layer boundaries, Asset/Portfolio naming, cursors, valuation tracks.
- `.agents/rules/ai-domain.md` — Pure `src/lib/ai/` vs `src/lib/server/ai/` layering, provider-agnostic engine + Gemini driver, shared schema across Function Calling & Structured Output façades, document-capable model catalog, confirmation-first idempotent imports.
- `.agents/rules/testing.md` — Test layout and no test-only production parameters.
- `.agents/rules/workflow.md` — Agent workflow and `pnpm verify`.

---

## Root & Styling (`src/`, `src/styles/`)

- `src/app.scss` — Entry stylesheet `@use`-ing all `src/styles/*` layers in order.
- `src/app.d.ts` — SvelteKit `App.Locals` type declarations (`user`, `sessionId`).
- `src/app.html` — SvelteKit HTML shell.
- `src/hooks.ts` — SvelteKit universal transport hooks (lossless `Decimal` serialization).
- `src/hooks.server.ts` — Server request hook resolving session cookies and guarding authenticated routes.
- `src/styles/tokens.scss` — Static Sass variables resolved at compile time, imported explicitly with `@use 'tokens' as *;` (resolved via Vite `loadPaths: ['src/styles']`) (control heights `$control-h-lg/md/sm` = 38/32/28px, colors, surfaces, borders, radii, semantic status tones).
- `src/styles/base.scss` — Global element resets (`box-sizing`, typography, `button { font-family: inherit }`, `[hidden] { display: none !important }`, `.num` tabular numerals, `.muted`, `.num-right`).
- `src/styles/buttons.scss` — Button variants (`.btn`, `.btn--filled`, `.btn--outlined`, `.btn--text`, `.btn--icon`, `.btn--danger`, `.btn--sm`).
- `src/styles/forms.scss` — Shared form layout & inputs (`.field`, `.input`, `.form-grid`, `.span-2`).
- `src/styles/primitives.scss` — Reusable UI primitives (`.card`, `.badge*`, `.badges*`, `.table*`, `.sub`, `.asset-link`, `.estimated-value`, `.empty*`, `.empty-card`, `.modal-form*`, `.row-actions`, `.tx-edit-box`, `.pill-group`, `.pill*`, `.stack`, `.page-head`, `.head-controls`, `.asof-row`, `.asof-input`, `.section-head`, `.section-title`, `.inline-link`, `.kpi-grid`, `.kpi*`, `.chart-card*`, `.legend-chip*`, `.dot`, `.estimated-mark`, `.popover-*`).

---

## Pure Finance Engine (`src/lib/finance/`)

Pure TypeScript in three layers: **root primitives** → **single-asset engines (`assets/`)** → **multi-asset engines (`portfolio/`)** (see `docs/DESIGN.md` §Finance Layering).

### Core Primitives (Scope-Agnostic)

- `calendar.ts` — ANBIMA Brazilian business-day calendar (`isBusinessDay`, `countBusinessDays`, `listBusinessDays`, `businessDaysInMonth`).
- `interfaces.ts` — Zero-dependency leaf exporting domain enum tuples/types (`ASSET_CLASSES`/`AssetClass`, `RF_TYPES`/`RfType`, `TAX_REGIMES`/`TaxRegime`, `INDEXERS`/`Indexer`, `TRANSACTION_TYPES`/`TransactionType`, `INDEX_NAMES`/`IndexName`) and the `unique symbol`-branded `MarketBenchmarkId`.
- `rates.ts` — Shared ANBIMA 252-day rate conversions (`ANBIMA_BUSINESS_DAYS_PER_YEAR`, `annualToDailyRate`, `annualToMonthlyRate`) and binary-search `RateSeries` class.
- `market-data.ts` — Immutable `MarketData` snapshot container holding pre-indexed BCB `RateSeries`, external benchmark series, and normalized `Decimal` macro assumptions.
- `transactions.ts` — Shared `LedgerTransaction` event contract consumed across root primitives, single-asset engines, and portfolio engines.
- `returns.ts` — Amortization-safe gross/net total return identity (`computePositionReturns`).
- `valuation.ts` — Market valuation snapshot types (`MarketValuationSnapshot`, `PriceSource`), `ValuationCursor`, `GrossNet<T>`, `ValuationTracks<T>`, `mapGrossNet`, `mapValuationTracks`, `findLatestValuationOnOrBefore`, and `adjustQuoteForSubsequentSplits`.
- `tax.ts` — Regressive Brazilian IR & come-cotas credit estimators (`estimatePositionTax`, `estimateOpenLotsTax`, `resolveRegressiveIrRate`, `PositionTaxSummary`, `OpenLotsTaxSummary`).
- `xirr.ts` — 365-day calendar XIRR solver (`calculateXirr`, `buildLedgerCashFlows`, `calculateGrossAndNetXirr`).
- `benchmarks.ts` — `BENCHMARK_REGISTRY` (`CDI`, `IPCA`, `SELIC`), `AvailableBenchmarkId`, validating constructors (`toMarketBenchmarkId`, `toAvailableBenchmarkId`), and cumulative wealth-index builder (`computeBenchmarkSeries`).
- `labels.ts` — Portuguese UI labels, indexer/asset-class options, default tax-regime rules, IPCA anniversary resolution (`resolveAnniversaryConfig`), and compact asset type/rate formatting (`formatIndexerRate`, `formatAssetTypeLabel`, `AssetTypeSummary`).

### Single-Asset Engines (`src/lib/finance/assets/`)

One financial instrument at a time:

- `types.ts` — Shared single-asset historical input and cursor contracts (`AssetHistoryInput`, `DailyAssetValuation`, `AssetDailyCursor`).
- `daily-cursor.ts` — Asset-class daily valuation cursor dispatcher (`createAssetDailyCursor`).
- `ledger/core.ts` — Shared `OpenLot`, `LedgerTotals`, `abstract class LedgerAccount`, `replayAccount`, chronological sorting, disposal quantity resolution, and `abstract class LedgerCursor`.
- `ledger/lot-fifo.ts` — `LotFifoAccount` engine (`replayLotFifoLedger`) with FIFO lot consumption, amortizations, and come-cotas.
- `ledger/lot-fifo-cursor.ts` — Monotonic forward `LotFifoCursor` stepping open FIFO lots across sampled dates.
- `ledger/weighted-average.ts` — `WeightedAverageAccount` engine (`replayWeightedAverageLedger`) for Preço Médio Ponderado and splits.
- `ledger/weighted-average-cursor.ts` — Monotonic forward `WeightedAverageCursor` stepping weighted-average state across sampled dates.
- `fixed-income/curve.ts` — ANBIMA 252-day Marcação na Curva engine (`calculateFixedIncomeCurve`) and monotonic `CurveCursor`.
- `fixed-income/daily-cursor.ts` — Monotonic `FixedIncomeDailyCursor` combining `CurveCursor`, `LotFifoCursor`, and `ValuationCursor`.
- `fixed-income/position.ts` — Full Renda Fixa position evaluator (`evaluateFixedIncomePosition`) combining FIFO ledger, curve, market valuation, tax, and XIRR.
- `fixed-income/projection.ts` — Forward-looking Renda Fixa maturity/target-date projection engine (`projectFixedIncomePosition`).
- `funds/daily-cursor.ts` — Monotonic `FundDailyCursor` combining `LotFifoCursor` and `ValuationCursor`.
- `funds/position.ts` — Fundo de Investimento position evaluator (`evaluateFundPosition`) with FIFO lots and prepaid come-cotas credits.
- `variable-income/daily-cursor.ts` — Monotonic `VariableIncomeDailyCursor` combining `WeightedAverageCursor`, `ValuationCursor`, and split adjustments.
- `variable-income/position.ts` — Renda Variável (`FII`, `ETF`, `ACAO`) position evaluator (`evaluateVariableIncomePosition`) using Preço Médio Ponderado and split adjustments.

### Portfolio Engines (`src/lib/finance/portfolio/`)

Across `N` assets, composing `assets/` and root primitives:

- `aggregate.ts` — Cross-asset portfolio aggregator (`aggregatePortfolio`, `AssetSnapshot`), consolidated Curva/Mercado KPIs, XIRR, allocation slices, maturity buckets, and safety summary.
- `types.ts` — Portfolio TWR and Shadow Portfolio comparison contracts (`PortfolioPerformanceSeries`, `PortfolioComparisonSeries`, `BenchmarkComparisonSeries`, `ShadowPortfolioSeries`).
- `timeline.ts` — Timeline construction (`buildPerformanceTimeline`) and stateful `DailyPortfolioAccumulator` (`addAsset`).
- `daily-state.ts` — Shared daily portfolio state & TWR engine (`computeDailyPortfolioState`).
- `twr.ts` — Dashboard TWR wealth-index entry point (`calculatePortfolioPerformance`).
- `comparison.ts` — R$ wealth, cumulative net invested capital, and counterfactual Shadow Portfolio ("E se...") engine (`calculatePortfolioComparison`).
- `downsample.ts` — Chart-oriented timeline decimation (`downsamplePerformanceSeries`, `downsampleComparisonSeries`).

---

## Pure AI Domain Layer (`src/lib/ai/`)

Pure client-safe TypeScript defining document attachment limits/MIME resolution, generic chat proposal contracts, the canonical fixed-income extraction contract, and deterministic idempotent matching heuristics shared across both AI calling façades and UI confirmation flows:

- `attachments.ts` — Shared document attachment size/count limits (`MAX_DOCUMENT_BYTES`, `MAX_DOCUMENT_COUNT`), accepted extensions (`SUPPORTED_DOCUMENT_ACCEPT`), MIME resolver (`resolveDocumentMimeType`), and client batch validation (`validateStagedDocuments`) supporting PDF, DOCX/Office, spreadsheets, text, and images.
- `messages.ts` — Generic chat message attachment metadata, proposal status enum, and discriminated proposal/result envelopes (`AiMessageProposal`, `AiMessageProposalResult`).

- `fixed-income-import-schema.ts` — Single Zod v4 extraction schema (`fixedIncomeStatementExtractionSchema`, nullable `ratePercent`, per-row `brokerName` and `statementDate`), canonical JSON Schema (`FIXED_INCOME_IMPORT_JSON_SCHEMA` via `z.toJSONSchema()`), proposal contracts (`FixedIncomeImportProposal`, `MatchedFixedIncomeRow`, `MatchConfidence`, `ExistingManualValuationSnapshot`, `FixedIncomeImportSummary` with `valuationDates`), and confirmation schema (`confirmFixedIncomeImportSchema` with per-row `statementDate` and `brokerId`).
- `fixed-income-matcher.ts` — Deterministic weighted heuristic matcher (`matchExtractedFixedIncomePositions`) pairing extracted broker/B3 statement rows with existing Renda Fixa assets (global 1-to-1 greedy assignment, per-row fuzzy broker matching and fallback `statementDate` estimation, IR tax-regime cross-check, null/0 rate shielding).
- `fixed-income-import-diff.ts` — Pure Renda Fixa per-asset diff engine (`createInitialImportDraft`, `computeRowDiff`, `resolveDbValuation`, `syncRowForStatementDateChange`, `groupRowsByBroker`, `validateAndBuildConfirmPayload`) handling safe defaults, first-class `brokerId` diffing, per-row `statementDate`, rate & omitted-field shielding, lot-history locks, broker grouping, and triage classification.

---

## Server Layer (`src/lib/server/`)

- `ai/errors.ts` — Typed `AiEngineError` carrying user-facing pt-BR messages and HTTP status codes, plus `aiErrorResponse` JSON error mapper.
- `ai/driver.ts` — Provider-agnostic `AiDriver` interface and normalized chat/structured/multi-document/tool/session contracts.
- `ai/documents.ts` — Server-side multi-document batch validation (`validateDocuments`, up to 5 files × 20 MB), `File[]` reader (`filesToRawDocuments`), and MIME normalization.
- `ai/drivers/gemini/driver.ts` — Gemini provider driver wrapping `@google/genai`'s unified Interactions API (`ai.interactions.create`) for stateful chained chat (`store: true`, `previous_interaction_id`, lazy `function_result`, expiry/model-switch history replay) and stateless structured extraction (`store: false`, `response_format`).
- `ai/drivers/gemini/errors.ts` — Gemini SDK error classification (`isGeminiSessionExpiredError`) and pt-BR `AiEngineError` translation (`mapGeminiError`).
- `ai/drivers/gemini/models.ts` — Realtime Gemini model catalog client and capability filter (`fetchGeminiModels`, `filterGeminiModels`).
- `ai/client.ts` — Provider-agnostic AI engine entry point (`getAiStatus`, `runAiChat`, `runAiStructured`) delegating to the active driver.
- `ai/prompts.ts` — Shared Brazilian Renda Fixa multi-document and B3 extraction rules (`FIXED_INCOME_EXTRACTION_RULES`, `FIXED_INCOME_STRUCTURED_SYSTEM_PROMPT`, `ASSISTANT_CHAT_SYSTEM_PROMPT`).
- `ai/conversations.ts` — Tenant-scoped SQLite persistence for `ai_conversations` (including opaque provider session state and pending tool calls) and `ai_messages` (`listConversations`, `getConversation`, `deleteConversation`, `persistChatExchange`, `assertPendingProposalMessage`, `updateMessageProposalStatus`).
- `ai/facades/chat.ts` — Function Calling conversational façade (`sendChatMessage`) accepting 0–5 documents, resolving lazy tool results, declaring `propose_fixed_income_positions` with `FIXED_INCOME_IMPORT_JSON_SCHEMA`, and staging heuristic-matched proposals.
- `ai/facades/extract-fixed-income.ts` — Structured Output multi-document extraction façade (`extractFixedIncomeFromDocuments`) sharing the exact same JSON Schema and heuristic matcher.
- `preferences.ts` — Tenant-scoped SQLite persistence for user AI preferences (`getGeminiPreferences`, `saveGeminiPreferences`).

- `auth/password.ts` — Node `crypto` `scrypt` password hashing and timing-safe verification (`hashPassword`, `verifyPassword`).
- `auth/schemas.ts` — Zod validation schemas for login and registration forms (`parseLoginForm`, `parseRegisterForm`).
- `auth/session.ts` — User registration/login, SQLite-backed sliding sessions, cookie helpers, and `requireUserDb`.
- `db/index.ts` — SQLite (`better-sqlite3`) + Drizzle singleton (`getDb`), `UserDb` tenant context, test DB factory (`createDb`), and migration runner (`runMigrations`).
- `db/schema.ts` — Drizzle table definitions (`users`, `sessions`, `brokers`, `assets`, `fixedIncomeTerms`, `transactions`, `manualValuations`, `cachedOnlineValuations`, `marketBenchmarks`, `indexRates`, `projectionAssumptions`, `uiState`), `decimalText` custom column mapping, and DB storage enum tuples (`ONLINE_VALUATION_SOURCES`, `INDEX_PERIOD_TYPES`, `INDEX_SOURCES`).
- `db/seed.ts` — Centralized new-user tenant seeding (`seedNewUser`) inserting default market benchmarks.
- `drizzle/0006_add_yahoo_asset_sync.sql` — Adds the per-asset online sync opt-in flag.
- `drizzle/0007_unique_yahoo_asset_valuations.sql` — Deduplicates and uniquely indexes Yahoo valuations per asset/date.
- `drizzle/0008_rename_online_sync_column.sql` — Renames `yahoo_sync_enabled` to `online_sync_enabled`.
- `drizzle/0009_unify_online_valuations.sql` — Unifies online benchmark & asset quotes into `cached_online_valuations` and renames `market_valuations` to `manual_valuations`.
- `drizzle/0010_add_custom_benchmarks.sql` — Adds the tenant-scoped `custom_benchmarks` table for user-defined comparison benchmarks.
- `drizzle/0011_unify_market_benchmarks.sql` — Renames `custom_benchmarks` to `market_benchmarks`, seeds `IBOV`/`IFIX`/`IVVB11`, and seeds `dashboard.marketBenchmarks` in `ui_state`.
- `drizzle/0012_drop_market_benchmark_label.sql` — Drops the `label` column from `market_benchmarks` so symbols serve directly as labels.
- `drizzle/0018_add_preferences.sql` — Adds the tenant-scoped `preferences` table (`gemini_api_key`, `gemini_model`).
- `drizzle/0019_add_ai_chat.sql` — Adds the tenant-scoped `ai_conversations` and `ai_messages` tables for persisted assistant threads and staged import proposals.
- `drizzle/0020_add_ai_session_state.sql` — Clears prior `ai_messages`/`ai_conversations` rows and adds provider-agnostic session columns (`provider_session_id`, `provider_session_model`, `pending_tool_calls_json`) to `ai_conversations`.
- `forms.ts` — Zod-based `FormData` parsing & validation primitives (`parseFormSchema`, `safeParseFormSchema`, `positiveInt`, `requiredString`, `optionalString`, `optionalPositiveInt`, `optionalNonNegativeInt`, `requiredDecimal`, `optionalDecimal`, `requiredIsoDate`, `optionalIsoDate`, `requiredEnum`, `parseJsonField`, `jsonRequiredDecimal`, `jsonOptionalDecimal`, `isOneOf`).
- `bills/helpers.ts` — Shared tenant-scoped bills persistence helpers (`findOwnedBillCycleById`, `findOwnedBillCycleByMonth`, `isCycleClosed`, `loadOwnedMemberIds`, `loadMemberAndMethodLookups`, `validateParticipantsAndPaymentSource`, `loadFallbackActiveParticipants`, `insertEntryParticipants`).
- `bills/schemas.ts` — Shared bills Zod form schemas (`participantsJsonSchema`, `incomeCapPercentSchema`, `toggleActiveSchema`).
- `bcb/format.ts` — BCB SGS date-window chunking helper (`buildDateChunks`).
- `bcb/sync.ts` — BCB SGS API sync for `CDI`, `SELIC`, `IPCA` (`syncAllBcbIndices`, `syncBcbIndex`, `getIndexSyncStatus`).
- `yahoo/client.ts` — `yahoo-finance2` driver (`fetchYahooDailySeries`) fetching daily close / adjClose prices.
- `quotes/sync.ts` — Unified symbol-based online quote sync (`syncAllMarketSymbols`, `syncSymbolQuotes`, `syncAssetOnlineQuotes`, `getMarketSyncStatuses`, `getAssetOnlineSyncStatus`, `setAssetOnlineSyncEnabled`, `queryUserEarliestTxDate`) backed by `cached_online_valuations`.
- `quotes/benchmarks.ts` — Tenant-scoped market benchmark CRUD (`listMarketBenchmarks`, `createMarketBenchmark`, `deleteMarketBenchmark`) validating availability through `quotes/sync.ts`.
- `portfolio/market-data.ts` — Request-scoped `MarketDataProvider` lazily loading and memoizing BCB rates, tenant assumptions (`getBcbRates`), market benchmark prices (`getAllRates`), and market benchmark definitions (`getMarketBenchmarkDefinitions`).
- `portfolio/loader.ts` — Shared SQLite batch/relation loader (`loadPortfolioAssets`, `loadAssetRelations`, `LoadedAsset`), valuation merging (`selectAssetValuations`, `mergeAssetValuations`), fixed-income term resolution (`resolveLoadedFixedIncomeTerms`), and row/DTO mappers (`toAssetHistoryInput`, `toTransactionRow`, `toValuationRow`).
- `portfolio/evaluator.ts` — Per-asset finance engine dispatcher and position normalizer (`evaluatePortfolioAssets`, `partitionEvaluatedAssets`, `CompletePositionMetrics`, `EvaluatedAssetResult`, `AssetEvaluationError`).
- `portfolio/assets.ts` — Asset list builder (`listAllAssets`, `listAssetOptions`), unified detail loader (`getAssetDetail`), and portfolio-wide transaction listing (`listGlobalTransactions`).
- `portfolio/compare.ts` — Comparison page loader (`getPortfolioComparison`) deriving portfolio-wide facets, applying `AssetFilter`, and computing TWR + Shadow Portfolio series.
- `portfolio/fixed-income.ts` — Renda Fixa detail & projection loader (`getFixedIncomeAssetDetail`).
- `portfolio/dashboard.ts` — Dashboard summary loader (`getPortfolioDashboard`) combining consolidated metrics and TWR performance series.
- `portfolio/settings.ts` — Tenant-scoped CRUD for user brokers and macro projection assumptions (`listBrokers`, `createBroker`, `deleteBroker`, `listProjectionAssumptions`, `saveProjectionAssumptions`).
- `portfolio/schemas/assets.ts` — Zod form schemas for portfolio asset creation and editing (`parseAssetClassForm`, `parseNonRfAssetForm`, `parseFixedIncomeAssetForm`).
- `portfolio/schemas/transactions.ts` — Zod form schema for ledger transactions (`parseTransactionForm`).
- `portfolio/schemas/valuations.ts` — Zod form schema for manual market quotes / PU snapshots (`parseMarketValuationForm`).
- `portfolio/mutations.ts` — Tenant-scoped form-driven CRUD, deletions, and ledger dry-run validation (`createAssetFromForm`, `updateAssetFromForm`, `deleteAsset`, `createTransactionFromForm`, `updateTransactionFromForm`, `deleteTransaction`, `createMarketValuationFromForm`, `deleteMarketValuation`).
- `portfolio/import-fixed-income.ts` — Renda Fixa match-context loader (`loadFixedIncomeMatchContext`) and atomic idempotent statement import executor (`applyFixedIncomeImport`).
- `toast.ts` — Request-scoped form-action (`toast`) and flash-cookie (`setFlashToast`, `consumeFlashToast`, `FLASH_TOAST_COOKIE_NAME`) helpers via `getRequestEvent()`.
- `ui-state.ts` — Tenant-scoped SQLite persistence driver for transient UI state (`getUiState`, `setUiState`).

---

## Shared Utilities (`src/lib/utils/`)

- `date.ts` — Pure UTC ISO date arithmetic (`parseIsoDate`, `formatIsoDate`, `addCalendarDays`, `addMonths`, `calendarDaysBetween`, `isoToBrDate`, `brDateToIso`, `getTodayIsoDate`).
- `decimal.ts` — `decimal.js` wrapper (`d`, `sum`, `maxZero`, `zeroArray`, `roundMoney`, `ONE`, `ZERO`, `HUNDRED`, `parseDecimalInput`, `formatDecimalInput`, BRL/PU/quantity/percent formatters, plus shared `devalue` / SvelteKit transport codecs `encodeDecimal`, `decodeDecimal`, `decimalTransport`, `decimalReducers`, `decimalRevivers`).
- `disclosure.svelte.ts` — Svelte 5 runes disclosure controller (`createDisclosure`, `Disclosure`) for collapsible drawers and inline panels with locked-open and dismissible auto-open signals.
- `asset-filter.ts` — Composable multi-select asset filtering (`AssetFilter`, `matchesAssetFilter`, `deriveAssetFilterFacets`, URL query parsing/serialization).
- `chart.ts` — Tree-shaken Chart.js registration (`Chart` with Doughnut + Line controllers/scales), pinned + deterministic hashed palette helpers (`getAllocationSliceColor`, `getPerformanceSeriesColor`), and in-place data sync helpers (`cloneChartData`, `syncChartData`).
- `performance-chart.ts` — Shared timeframe/tax/valuation options, windowing, TWR rebasing, date formatting, and Chart.js dataset/options/tooltip builders (`resolveWindowStartIndex`, `rebaseToPeriodReturns`, `selectValuationTrack`, `toPercentChartPoints`, `toBrlChartPoints`, `buildPortfolioLineDataset`, `buildBenchmarkLineDataset`, `buildCdiAfterBodyCallback`, `buildPerformanceChartOptions`).
- `sort.ts` — Multi-type table comparison helpers (`compareValues`, `SortKind`).
- `table-sort.svelte.ts` — Svelte 5 runes sortable table controller (`createTableSort`).
- `toast.ts` — Shared Zod toast payload schemas, types, and duration resolver (`ToastPayload`, `ToastVariant`, `parseToastPayload`, `parseFormToast`, `resolveToastDurationMs`).
- `ui-state.ts` — Shared UI state key registry (`assets.*`, `dashboard.marketBenchmarks`, `compare.benchmarks`), Zod schemas, and `saveUiState` client helper (`UI_STATE_SCHEMAS`, `ASSET_TABLE_COLUMNS`, `isUiStateKey`, `saveUiState`).

---

## UI Components (`src/lib/components/`)

Shared Svelte 5 components split into domain-agnostic UI primitives (`ui/`) and domain-focused folders (`auth/`, `charts/`, `format/`, `portfolio/`). Single-route page fragments are co-located alongside their routes under `src/routes/`.

- `auth/AuthCard.svelte` — Centered authentication card shell for login and registration pages.
- `bills/ParticipantSelect.svelte` — Reusable weighted bills participant selector (presets, custom weight toggle, and hidden `participantsJson` submission) shared by `EntryForm` and `RecurringTemplateForm`.
- `bills/PaymentSourceSelect.svelte` — Grouped payment method / direct member selector for bills forms.
- `charts/BenchmarkFootnotes.svelte` — Estimated/partial-coverage benchmark and pre-tax simulation footnotes for chart cards.
- `charts/TimeframeSelector.svelte` — Reusable timeframe `SegmentedControl` (`1M`, `3M`, `6M`, `YTD`, `1A`, `Tudo`).
- `format/Money.svelte` — Exact BRL currency formatter component (optional `signed` mode).
- `format/Percent.svelte` — Exact percentage formatter component (configurable decimals, `signed`, `suffix`).
- `import-review/types.ts` — Shared domain-agnostic UI types (`ImportReviewStatus`, `ImportFieldState`, `ImportPillTone`, `ImportSummaryPill`, `ImportTriageTabOption`).
- `import-review/session.svelte.ts` — `SvelteSet`-backed reactive modal session controller (`createImportReviewSession`) managing triage tabs, visible-tab-scoped selection/expansion, and unchanged-field disclosures.
- `import-review/ImportReviewSummaryCard.svelte` — Compact chat-inline card rendering `PENDING` summary pills (`Revisar importação` / `Descartar`), `CONFIRMED` outcomes, and `DISMISSED` banners.
- `import-review/ImportReviewModal.svelte` — Wide `<ModalDialog size="xl">` review shell with sticky triage bar (`Selecionar todos`, `SegmentedControl`, `Expandir todos`) and sibling `<ConfirmDialog>` dirty-cancel guard.
- `import-review/ImportReviewRowCard.svelte` — Collapsible selectable item card with summary badges, metric delta slot, unchanged-fields disclosure, and optional statement footer.
- `import-review/ImportDiffField.svelte` — Per-field diff wrapper with `Atual | Extrato` switch, semantic state tints (`keep` / `ai` / `custom` / `locked`), and untruncated clickable comparison hints.
- `portfolio/AssetFilterBar.svelte` — Reusable multi-select asset class and Renda Fixa sub-filter pill bar.
- `portfolio/AssetImportModal.svelte` — Drag-and-drop multi-document (1–5 files) Renda Fixa importer modal built on `ModalDialog`, calling `/api/ai/extract-fixed-income` and transitioning directly into `FixedIncomeImportModal` (with a discard `ConfirmDialog` guard).
- `portfolio/AssetTypeBadges.svelte` — Compact inline asset class, Renda Fixa subtype, and indexer/rate badge cluster shared by `/investments/dashboard` and `/investments/assets`.
- `portfolio/FixedIncomeAssetForm.svelte` — Create/edit form for Renda Fixa asset metadata and terms.
- `portfolio/fixed-income-import.remote.ts` — Self-contained SvelteKit remote query (`getFixedIncomeImportContext`) and commands (`confirmFixedIncomeImport`, `dismissFixedIncomeImport`).
- `portfolio/FixedIncomeImportCard.svelte` — Chat proposal summary card for `/assistant` rendering `<ImportReviewSummaryCard>` (`PENDING` / `CONFIRMED` / `DISMISSED` + dismiss action) and opening `FixedIncomeImportModal`.
- `portfolio/FixedIncomeImportModal.svelte` — Self-contained Renda Fixa review modal wiring `fixed-income-import-diff.ts`, broker divider groups, `createImportReviewSession`, `<ImportReviewModal>`, and `confirmFixedIncomeImport`.
- `portfolio/FixedIncomeImportRowFields.svelte` — Renda Fixa expanded field grid (`Vínculo` combobox, per-row `Data base` with estimated badge, `Corretora` selector, new/changed/unchanged field modes, locked lot-history & populated-field tooltips).
- `portfolio/NonRfAssetForm.svelte` — Create/edit form for `FII`, `ETF`, `FUNDO`, and `ACAO` assets.
- `portfolio/TotalReturnKpiCard.svelte` — Shared "Lucro Total (Bruto / Líquido)" KPI card used across `/investments/dashboard`, `FixedIncomePositionView`, and `NonRfPositionView`.
- `portfolio/TransactionForm.svelte` — Adaptive transaction entry/edit form across all asset classes and event types.
- `portfolio/TransactionTable.svelte` — Shared transaction history table with configurable columns (`showAsset`, `showUnitPrice`, `showFee`, `showContractedRate`) and Edit/Delete row actions.
- `portfolio/XirrKpiCard.svelte` — Shared "TIR (XIRR) (Bruto / Líquido)" KPI card used across `/investments/dashboard`, `FixedIncomePositionView`, and `NonRfPositionView`.
- `ui/AttachmentChip.svelte` — Domain-agnostic file attachment chip/row with MIME/extension-aware file icon (`FileSpreadsheet`, `FileImage`, `FileCode`, `FileText`, `File`), truncated filename, formatted byte size, `inline`/`block` layout, `on-accent` tone, and optional remove button.
- `ui/Callout.svelte` — Reusable persistent/contextual status callout box supporting `error`, `warning`, and `info` variants.
- `ui/ChartCanvas.svelte` — Reusable reactive Chart.js `<canvas>` wrapper with split lifecycle (`type`) and in-place `.update()` props (`data`, `options?`).
- `ui/CollapsibleCard.svelte` — Plain `.card` drawer shell with standardized header, optional subtitle snippet, and in-card `Fechar` button bound to `Disclosure`.
- `ui/CollapsibleToggle.svelte` — Remote toggle button bound to `Disclosure` with `primary` (`btn--filled` → `btn--outlined`) and `secondary` (`btn--outlined`) variants.
- `ui/ColumnPicker.svelte` — Reusable dropdown checklist for toggling table column visibility.
- `ui/Combobox.svelte` — Searchable input + dropdown select supporting free-text value mode and `displayLabel` selection mode.
- `ui/ConfirmDialog.svelte` — Confirmation dialog for destructive actions composed on top of `ModalDialog` (`size="sm"`).
- `ui/ModalDialog.svelte` — Native `<dialog>` modal shell supporting `sm` / `md` / `lg` / `xl` sizes, optional close button, header/subheader/footer snippets, and backdrop/Escape dismissal.
- `ui/DateInput.svelte` — Locale-friendly date input component (`DD/MM/YYYY` display with ISO submission).
- `ui/HelpTooltip.svelte` — Hover/focus explanation popover for financial concepts.
- `ui/PopoverMenu.svelte` — Reusable dropdown menu shell with outside-click and Escape handling using Svelte 5 snippets.
- `ui/SegmentedControl.svelte` — Standard exclusive single-select control (owns `.segmented*` styles) for mode/view/enum switches (`Bruto | Líquido`, `Na Curva | A Mercado`, etc.); sizes `lg`/`md`/`sm`.
- `ui/SortableTh.svelte` — Sortable `<th>` header button bound to `createTableSort`.
- `ui/ToastHost.svelte` — Top-layer `popover="manual"` toast notification viewport positioned beside `NavRail`.
- `ui/toast.svelte.ts` — Colocated Svelte 5 toast controller and context (`createToastController`, `getToastContext`, `setToastContext`, `ToastController`, `ActiveToast`).
- `ui/ToggleSwitch.svelte` — Reusable pill toggle switch input with optional label and form/change handler support.

---

## Routes (`src/routes/`)

- `+layout.server.ts` — Exposes authenticated `user` to the layout shell.
- `+layout.svelte` — Top navigation shell (`Dashboard`, `Comparador`, `Ativos`, `Lançamentos`, `Configurações`, user badge + logout).
- `+page.server.ts` / `+page.svelte` — Portfolio dashboard (`Na Curva | A Mercado` KPIs, `PerformanceChartCard`, allocation cards, positions table).
- `AllocationCard.svelte` — Portfolio allocation breakdown card supporting both progress-bar (`variant="bars"`) and Chart.js doughnut (`variant="pie"`) views.
- `PerformanceChartCard.svelte` — Interactive TWR line chart (`Bruto | Líquido`, timeframe rebasing, benchmark chips, `% do CDI` badge).
- `compare/+page.server.ts` / `compare/+page.svelte` — Portfolio & filtered-slice comparator (`AssetFilterBar`, `ComparisonChartCard`, benchmark management dialog).
- `compare/ComparisonChartCard.svelte` — Interactive R$ Shadow Portfolio ("E se...") & TWR chart with `PopoverMenu` benchmark picker and summary comparison table.
- `compare/schemas.ts` — Zod validation schema for market benchmark symbol forms (`marketBenchmarkSymbolSchema`).
- `login/+page.server.ts` / `login/+page.svelte` — Username/password sign-in page.
- `register/+page.server.ts` / `register/+page.svelte` — New user registration page.
- `logout/+page.server.ts` — Session invalidation and cookie-clearing `POST` action.
- `assets/+page.server.ts` / `assets/+page.svelte` — Asset creation drawer, dedicated `Importar` structured importer modal (`AssetImportModal`), composable multi-select `AssetFilterBar`, and sortable portfolio asset list.
- `assets/[id]/+page.server.ts` / `assets/[id]/+page.svelte` — Single-asset detail view, edit form, quick transaction & valuation entry, and history tables.
- `assets/[id]/AssetProjectionCard.svelte` — Renda Fixa forward projection card with custom target date selector.
- `assets/[id]/FixedIncomePositionView.svelte` — Renda Fixa KPI grid, estimated-curve banner, and open FIFO lots table.
- `assets/[id]/NonRfPositionView.svelte` — Non-RF KPI grid and (for Fundos) open FIFO lots table.
- `ledger/+page.server.ts` / `ledger/+page.svelte` — Global transaction ledger with inline edit and delete actions.
- `settings/+page.server.ts` / `settings/+page.svelte` — BCB & Yahoo Finance sync controls, global projection assumptions, and broker management.
- `settings/SyncStatusCard.svelte` — Route-local sync trigger, result log, and cache status table shared by the BCB and Yahoo Finance panels on `/settings`.
- `settings/schemas.ts` — Zod form schemas for settings actions (`brokerFormSchema`, `assumptionsFormSchema`).
- `api/sync/bcb/+server.ts` — `POST` endpoint triggering BCB index synchronization.
- `api/sync/market/+server.ts` — `POST` endpoint syncing market benchmarks and the current user's online-enabled assets.
- `api/ui-state/+server.ts` — `PUT` endpoint validating and persisting transient UI state entries.
- `bills/settings/SettingsForm.svelte` — Route-local create/edit form for family members and payment methods on `/bills/settings`.
- `(app)/assistant/+page.server.ts` / `+page.svelte` / `ChatSidebar.svelte` / `ChatComposer.svelte` / `ChatFeed.svelte` / `ChatMessageProposal.svelte` — SQLite-persisted multi-thread AI assistant route with multi-document upload (1–5 files) and inline `FixedIncomeImportCard` confirmation.
- `api/ai/chat/+server.ts` — `POST` endpoint accepting JSON or `multipart/form-data` (up to 5 `document` entries) for conversational AI turns and staged tool proposals.
- `api/ai/conversations/[id]/+server.ts` — `DELETE` endpoint removing a tenant-owned assistant conversation.
- `api/ai/extract-fixed-income/+server.ts` — `POST` endpoint accepting 1–5 `document` uploads and executing the Structured Output document extraction façade.
