# Yahoo asset price sync plan

## Goal

Allow a user to opt an individual stock or ETF into Yahoo Finance price syncing, then observe whether Yahoo provides sufficiently fresh and reliable prices for that asset.

## Decisions

- The asset ticker field stores the exact Yahoo Finance symbol, including any exchange suffix (for example, `IVVB11.SA`). Crivo will not maintain a ticker-to-Yahoo-symbol catalog.
- Sync is opt-in per asset. The first UI entry point should be the asset detail page; a portfolio-wide settings action can be added later if useful.
- Reuse the existing Yahoo chart client and daily history fetch. Persist fetched close prices as Yahoo-sourced asset valuations.
- `close` is the initial price series; do not use `adjClose` for position valuation because it includes dividend adjustments, which could conflict with future dividend accounting.
- Keep manual valuation rows. When Yahoo sync is enabled, valuation selection should prefer Yahoo data while preserving manual rows so the user can switch back and so the sources can be compared.
- If no Yahoo quote is available for a requested date, fall back to the manual quote for that date.
- Show the latest successful sync and newest available quote for enabled assets so stale or failed data is visible.
- Keep Yahoo failures isolated from portfolio loading and calculations. Cached prices remain available offline.
- This is a long-term investment platform, not a live brokerage feed. A quote one day old is perfectly acceptable; up to three days old is still decent; more than a week old becomes annoying. Interpret freshness around market weekends and holidays rather than expecting a quote every calendar day.

## Split handling

Do not ignore or remove manual split transactions as part of the initial valuation-source toggle. Splits change historical quantities as well as quoted prices, and the existing Yahoo client currently fetches prices without importing split events. Ignoring split transactions before Yahoo split events are imported and reconciled can produce incorrect position quantities and values.

Before automating split transactions, validate that Yahoo provides complete split events for the symbols and history we care about, define deduplication against manually recorded splits, and test histories that cross a split date. Until then, manual split transactions remain part of the ledger even when Yahoo valuations are enabled.

## Phased implementation

### Phase 1: Define source selection and asset settings

- Add an asset-level `yahooSyncEnabled` setting and migration. The ticker field remains the exact user-provided Yahoo symbol; do not infer or rewrite symbols.
- Add a Yahoo valuation source and migration.
- Preserve manual valuations. With sync disabled, use manual valuations as today. With sync enabled, prefer a Yahoo row for a date when one exists, and otherwise use the manual row for that date. For an evaluation date, choose the latest available date after applying that per-date precedence.
- Keep manual split transactions active. This phase changes quote selection only.

**Exit criteria:** existing manual-only valuations behave as before; enabled assets can have both sources without deleting or overwriting either; same-date Yahoo data wins and manual data is the fallback.

### Phase 2: Implement and test the per-asset sync service

- Reuse `fetchYahooDailySeries` and store `close` values as Yahoo-sourced unit-price valuations.
- Restrict sync to supported stock/ETF asset classes with a non-empty Yahoo symbol.
- Fetch enough initial history to cover portfolio use (earliest relevant transaction with a buffer, bounded by Yahoo availability); incremental syncs use an overlap and upsert by asset/date/source.
- Treat an empty result or a Yahoo error as a sync failure, preserve cached data, and return a useful status without breaking portfolio reads.
- Add integration coverage for initial sync, incremental updates, source coexistence, date precedence, manual fallback, and failures.

**Exit criteria:** repeated syncs are idempotent; a failed or empty fetch leaves existing rows intact; per-date selection follows Phase 1 rules.

### Phase 3: Add the per-asset user flow

- On the asset detail page, let users enable or disable Yahoo sync and trigger a sync explicitly.
- Show the exact Yahoo symbol, last sync result/time, latest quote date, and any error. Make it clear when a displayed value is an older cached quote.
- Keep sync opt-in and user-triggered at first; do not add automatic background polling or a global sync button yet.

**Exit criteria:** users can enable, sync, inspect freshness, and disable an asset without losing manual valuations or split transactions.

### Phase 4: Pilot and validate price behavior

- Exercise symbols the user actually holds over multiple syncs and compare Yahoo updates with broker statements or other trusted records.
- Track missing symbols, stale quotes, empty histories, and failures. Adjust lookback, overlap, or UI status based on observed behavior.
- Use the product's freshness tolerance when evaluating the pilot: one day stale is fine, three days is decent, and more than seven days is annoying, accounting for non-trading days.
- Specifically validate histories around split dates. Yahoo close is split-adjusted, and Crivo also has split transactions and split-aware historical quote handling; confirm these do not double-adjust valuations before relying on imported history around splits.

**Exit criteria:** observed freshness and coverage are good enough for the intended portfolio use, and split-date calculations have known, tested behavior.

### Phase 5: Portfolio-wide manual sync and future split validation

- Implemented: Settings has a manual action to sync benchmarks and all enabled assets, with per-asset results and freshness. No scheduled/background sync is planned; this is a long-term investment tool, not a live brokerage feed.
- Keep split event validation and automatic split imports in upcoming ideas until there is a suitable split-affected holding to validate against. Do not silently discard manual split transactions.
- Revisit hybrid source behavior if Yahoo is unreliable, using the retained manual history and per-date fallback as the foundation.

## Validation questions

- How often do the symbols used by this portfolio return current daily closes, and how stale can the latest row become?
- Does Yahoo provide reliable split events for the instruments and history in use?
- Is `close`’s split adjustment compatible with Crivo’s transaction-date valuation and historical portfolio calculations? Test before relying on imported histories across split dates.

Yahoo Finance access through `yahoo-finance2` is unofficial; data availability and response shape are not guaranteed. Treat sync as best-effort and keep the source and freshness visible.
