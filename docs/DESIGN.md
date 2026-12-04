# Crivo — Design Rationale

Why the codebase is shaped the way it is. The rules themselves live in `.agents/rules/`. The file-by-file map lives in `docs/ARCHITECTURE.md`. This document changes rarely: only update it when a design decision changes.

---

## Exact Decimals

Brazilian fixed-income accrual compounds daily factors over hundreds of ANBIMA business days, so binary floating-point error builds up into visible centavo differences against broker statements. For that reason:

- All money, quantities, PUs, and rates are `decimal.js` values (`src/lib/finance/decimal.ts`).
- SQLite stores them as exact decimal strings (`TEXT`, via the `decimalText` Drizzle column), never `REAL`.
- `src/hooks.ts` serializes `Decimal` losslessly across the SvelteKit server/client boundary.
- Rates are always decimal fractions (`7.5% a.a.` → `"0.075"`, `110% CDI` → `"1.10"`, daily CDI `0.043739%` → `"0.00043739"`). This gives one convention for every engine, so `× 100` / `÷ 100` only ever happens at the UI and BCB boundaries.

## Finance Layering

`src/lib/finance/` is pure TypeScript (no database, no Svelte runtime), so every engine can be unit-tested without fixtures and reused on server or client. Inside it, a 3-layer DAG and purity boundaries are enforced by `dependency-cruiser` (`.dependency-cruiser.ts`) as part of `pnpm lint`:

```mermaid
flowchart LR
  root["Root primitives (*.ts) — scope-agnostic"] --> assets["assets/** — exactly 1 instrument"]
  assets --> portfolio["portfolio/** — N instruments"]
  root --> portfolio
```

- **Root primitives** (calendar, decimals, rates, tax, XIRR, valuation types) know nothing about a specific asset or portfolio.
- **Single-asset engines** (`assets/`) evaluate one instrument (ledger replay, curve accrual, position evaluation) and never import from `portfolio/`.
- **Portfolio engines** (`portfolio/`) only build on the two layers below them.

The `Asset` / `Portfolio` naming rule follows from this: a type's name says which layer it belongs to, so a name like `PortfolioAssetSnapshot` would blur the boundary.

## Monotonic Cursors

Daily timelines (TWR, comparison, charts) sample each asset at every business day across the whole history. Re-running a ledger or searching quotes from scratch for each date would be `O(days × events)`. Cursors keep that pass `O(days + events)`:

- A cursor is constructed once over pre-sorted inputs and only moves forward.
- `.sampleAt(targetDate: IsoDate)` advances to `targetDate` and returns the state as of that date. Each cursor's JSDoc must say how it carries values forward on dates with no event (e.g., `ValuationCursor` carries the last quote forward and returns `null` before the first one; when several quotes share a date, the last one wins).
- Shared stepping logic lives in `abstract` base classes (e.g., `LedgerCursor` in `assets/ledger/core.ts`), with concrete subclasses per cost-basis method (`LotFifoCursor`, `WeightedAverageCursor`) and per asset class (`FixedIncomeDailyCursor`, `FundDailyCursor`, `VariableIncomeDailyCursor`).

## Valuation Tracks

Every position can be read along two independent axes:

- **Basis:** `curve` (Marcação na Curva) vs. `market` (Marcação a Mercado).
- **Tax:** `gross` (Bruto) vs. `net` (Líquido, after estimated IR).

`src/lib/finance/valuation.ts` models this as `GrossNet<T>` and `ValuationTracks<T> = { curve: GrossNet<T>; market: GrossNet<T> }`, with `mapGrossNet` / `mapValuationTracks` to transform all tracks at once. This avoids flat 4-field names (`curveGross`, `curveNet`, `marketGross`, `marketNet`) that drift apart and can't be iterated generically.

Summaries that report both bases keep `curve` and `market` as **sibling nested objects sharing a common base valuation interface**. When an asset has no market quote, the whole `market` object is `null`, rather than a non-null object full of nullable fields or flat `*Curve` fields sitting next to a nested `market` object. That way the UI can check "is there a market quote?" once.

## Multi-User Auth

SQLite-backed users, sessions (`scrypt` hashing, sliding 30-day cookies), and `UserDb` tenant scoping are intentional, even for a local-first app. They let separate portfolios (family members, demo accounts) be hosted and demoed from one instance without sharing data. Every tenant-owned query goes through `UserDb` (`src/lib/server/db/index.ts`).

## SQLite-Backed UI State

Transient UI preferences (visible columns, sort state, selected benchmarks) are stored in the `ui_state` table through `/api/ui-state` rather than in `localStorage`, so:

- SSR renders the user's actual preferences on first paint (no column/layout flash after hydration).
- Preferences follow the user across devices and browsers.

Keys and their Zod schemas are registered in `src/lib/utils/ui-state.ts`.
