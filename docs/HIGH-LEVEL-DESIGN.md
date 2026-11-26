# Crivo — High-Level Design

A local-first, single-user Brazilian portfolio tracker built with a lean stack and first-class support for **Renda Fixa** (CRIs, CRAs, NTNs/Tesouro, CDBs, LCIs, LCAs, Debêntures), alongside **FIIs**, **Ações/ETFs**, and **Fundos**.

---

## 1. Core Principles

- **Ledger-first (Investment-only):** Positions and performance are derived from an immutable history of investment events (`BUY`, `SELL`, `AMORTIZATION`, `COUPON`, `DIVIDEND`, `JCP`, `MATURITY`, `SPLIT`, `COME_COTAS`). No broker cash-account tracking (no PIX deposit/withdrawal friction).
- **Renda Fixa done right:**
  - `AMORTIZATION` reduces remaining principal/cost basis and records returned cash — never misreported as a price drop.
  - `COUPON` records realized cash flow and deducts accrued interest from the curve balance.
  - Side-by-side **Marcação na Curva** (ANBIMA 252 business days, supporting inflation index lag) and **Marcação a Mercado** (user-entered market PU).
  - Forward projections to maturity using editable macro assumptions (IPCA, CDI, SELIC). _(IGP-M is intentionally out of scope for now.)_
- **Tax-accurate cost basis:** Respects Receita Federal accounting rules by asset class — **LOT FIFO** for Renda Fixa & Fundos, and **Preço Médio Ponderado** (weighted average cost across all brokers) for Ações, FIIs, and ETFs.
- **Exact decimal math:** Zero IEEE-754 floating-point arithmetic in financial calculations. Floats are only used at the display/formatting boundary.
- **Offline-resilient:** SQLite is the source of truth. Free BCB SGS index data is synced on demand in safe chunks and cached locally; if offline or stale, calculations gracefully fall back to the last known rate or user assumptions with a visible warning.
- **Lean stack, zero bloat:** Minimal dependencies, modern Svelte 5 runes, plain CSS.

---

## 2. Tech Stack

| Layer     | Choice                                          | Notes                                                            |
| --------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| Framework | **Svelte 5** (pure runes) + **SvelteKit v2**    | Node adapter (`adapter-node`) for local server execution         |
| Styling   | **Plain CSS**                                   | CSS custom properties (tokens), scoped component styles          |
| Database  | **SQLite** (`better-sqlite3`) + **Drizzle ORM** | Single local `.db` file, migrations via `drizzle-kit`            |
| Math      | **`decimal.js`**                                | Exact arbitrary-precision math for money, PUs, quotas, and rates |
| Testing   | **Vitest**                                      | Heavy unit coverage for the pure financial calculation engine    |
| Tooling   | **pnpm** + **git** + **TypeScript**             | Strict TS throughout                                             |

---

## 3. Money & Precision Strategy

- **Why not integer cents alone?** Renda Fixa PUs routinely have 6–8 decimal places (e.g., `1042.183942`), Fundos and Tesouro Direto allow fractional quantities, and ANBIMA 252-day compounding requires high-precision fractional exponents `(1 + r)^(1/252)`.
- **Storage:** All monetary amounts, quantities, PUs, and rates are stored in SQLite as **exact decimal strings (`TEXT`)** (e.g., `"1042.183942"`, `"0.075"`).
- **Conventions:**
  - Currency: **BRL only** for v1.
  - Rates: Always stored as **decimal fractions** (e.g., `7.5% a.a.` → `"0.075"`, `110% CDI` → `"1.10"`, daily CDI `0.043739%` → `"0.00043739"`) to avoid `/ 100` ambiguity across calculations.
  - Rounding: Intermediate calculations keep high precision; final BRL display values round half-up to 2 decimal places (`Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`).

---

## 4. Data Model (SQLite + Drizzle)

### 4.1 `brokers` (Corretoras)

Tracks the current custodian of each asset (metadata for organization; no heavy per-broker analytics required in v1).

- `id` (PK)
- `name` (TEXT, unique — e.g., `"BTG Pactual"`, `"XP"`, `"NuInvest"`)
- `notes` (TEXT, nullable)
- `created_at` (TEXT, ISO timestamp)

### 4.2 `assets` (Ativos)

Represents an asset position held at a single custodian (`broker_id`, updated in place on custody transfer / STVM).

> **v1 limitation:** Holding the exact same Renda Variável ticker (`ACAO`, `FII`, `ETF`) simultaneously across multiple brokers is intentionally not supported (single `broker_id` per asset; Renda Fixa titles can be registered as separate rows per broker if ever needed).

- `id` (PK)
- `name` (TEXT — e.g., `"CRA JBS 2030"`, `"Tesouro IPCA+ 2035"`, `"HGLG11"`)
- `ticker` (TEXT, nullable — e.g., `"HGLG11"`, `"ITUB4"`, CETIP code `"CRA02300..."`)
- `broker_id` (FK → `brokers.id`, nullable, `ON DELETE SET NULL`)
- `asset_class` (TEXT enum: `RENDA_FIXA` | `FII` | `ACAO` | `ETF` | `FUNDO`)
- `rf_type` (TEXT enum, nullable: `CDB` | `LCI` | `LCA` | `CRI` | `CRA` | `TESOURO` | `DEBENTURE` | `DEBENTURE_INCENTIVADA`)
- `tax_regime` (TEXT enum: `EXEMPT` | `REGRESSIVE_RF` | `EQUITY` | `FII` | `FUND_LONG` | `FUND_SHORT`)
- `issuer` (TEXT, nullable)
- `notes` (TEXT, nullable)
- `created_at` (TEXT)

### 4.3 `fixed_income_terms` (1:1 optional extension for `RENDA_FIXA` assets)

Holds the default contract terms for a Renda Fixa security.

- `asset_id` (PK, FK → `assets.id`)
- `indexer` (TEXT enum: `PRE` | `CDI_PCT` | `CDI_PLUS` | `IPCA_PLUS` | `SELIC_PLUS`) — _IGP-M intentionally omitted for now_
- `rate` (TEXT decimal — default annual spread or % of CDI, e.g. `"0.075"` or `"1.10"`)
- `index_lag_months` (INTEGER, default `1` for inflation-linked titles, `0` otherwise — models the 1–2 month _defasagem_ of IPCA titles and handles IBGE publication delay)
- `anniversary_day` (INTEGER, nullable, 1–31 — optional schema field reserved for future exact anniversary-date accrual, e.g., day 15 for NTN-B)
- `issue_date` (TEXT `YYYY-MM-DD`, nullable)
- `maturity_date` (TEXT `YYYY-MM-DD`, nullable)

### 4.4 `transactions` (Ledger)

Immutable log of all portfolio events. Multiple `BUY` entries for the same asset create distinct **lots** (preserving purchase date for IR brackets and per-lot contracted rate).

- `id` (PK)
- `asset_id` (FK → `assets.id`)
- `type` (TEXT enum: `BUY` | `SELL` | `AMORTIZATION` | `COUPON` | `DIVIDEND` | `JCP` | `MATURITY` | `SPLIT` | `COME_COTAS`)
- `date` (TEXT `YYYY-MM-DD`)
- `quantity` (TEXT decimal, nullable — used for `BUY`, `SELL`, `MATURITY`, and quota reduction on `COME_COTAS`)
- `unit_price` (TEXT decimal, nullable — PU / share price / quota value)
- `gross_amount` (TEXT decimal — total gross BRL value of the event; `"0"` for `SPLIT` and `COME_COTAS`)
- `tax_amount` (TEXT decimal, default `"0"` — IR retido na fonte on coupons/JCP/redemptions, or tax paid via quota reduction on `COME_COTAS`)
- `fee_amount` (TEXT decimal, default `"0"` — corretagem, emolumentos, B3 custody fee)
- `contracted_rate` (TEXT decimal, nullable — optional override on `BUY` when the same title is bought at a different yield on the secondary market or Tesouro Direto)
- `split_ratio` (TEXT decimal, nullable — e.g. `"10"` for 10:1 split, `"0.1"` for 1:10 grupamento)
- `notes` (TEXT, nullable)
- `created_at` (TEXT)

### 4.5 `market_valuations` (Marcações a Mercado / Cotações)

Historical snapshots of market price/PU for any asset.

- `id` (PK)
- `asset_id` (FK → `assets.id`)
- `date` (TEXT `YYYY-MM-DD`)
- `unit_price` (TEXT decimal — PU de mercado / cota / preço da ação)
- `source` (TEXT enum: `MANUAL` | `IMPORT`)
- `notes` (TEXT, nullable)
- `created_at` (TEXT)

### 4.6 `index_rates` (Séries Históricas BCB / Manual)

Cached historical rates for curve accrual.

- `id` (PK)
- `index_name` (TEXT enum: `CDI` | `SELIC` | `IPCA`)
- `date` (TEXT `YYYY-MM-DD`)
- `value` (TEXT decimal — normalized decimal fraction, e.g., `"0.00043739"` for daily CDI or `"0.0056"` for monthly IPCA)
- `period_type` (TEXT enum: `DAILY` | `MONTHLY`)
- `source` (TEXT enum: `BCB_SGS` | `MANUAL`)
- `fetched_at` (TEXT)
- _Unique index on `(index_name, date)`_

### 4.7 `projection_assumptions` (Premissas Globais)

Simple editable forward rates for projections and offline fallback.

- `index_name` (PK: `CDI` | `SELIC` | `IPCA`)
- `annual_rate` (TEXT decimal — e.g., `"0.045"` for 4.5% a.a. IPCA, `"0.115"` for 11.5% a.a. CDI)
- `updated_at` (TEXT)

---

## 5. Financial Calculation Engine

All calculation logic lives in a **pure TypeScript module (`src/lib/finance/`)** with zero database or Svelte dependencies, making every edge case directly testable in Vitest.

### 5.1 ANBIMA Business Day Calendar (252 dias úteis)

- Computes Brazilian national holidays algorithmically for any year:
  - Fixed: Confraternização Universal (01/01), Tiradentes (21/04), Dia do Trabalho (01/05), Independência (07/09), Nossa Sra. Aparecida (12/10), Finados (02/11), Proclamação da República (15/11), Consciência Negra (20/11, national from 2024+), Natal (25/12).
  - Movable (derived from Easter): Segunda e Terça de Carnaval, Sexta-feira Santa, Corpus Christi.
- Exposes `isBusinessDay(date)`, `countBusinessDays(start, end)`, and `businessDaysInMonth(year, month)`.

### 5.2 Ledger Replay & Cost Basis Accounting

Replays `transactions` chronologically per asset, dispatching accounting rules by asset class:

- **`LOT_FIFO` (`RENDA_FIXA`, `FUNDO`):**
  - `BUY`: Opens a new lot with `{ date, quantity, unitCost, costBasis, contractedRate, taxAlreadyPaid: 0 }`.
  - `SELL` / `MATURITY`: Consumes open lots in **FIFO** order, computing realized capital gain/loss (`proceeds - allocatedCostBasis - fees - tax`).
  - `AMORTIZATION`: Records realized cash returned (`gross_amount - tax_amount`) and reduces remaining cost basis / principal proportionally across open lots (floored at 0; excess treated as realized gain).
  - `COME_COTAS` (Fundos): Reduces open lot quota `quantity` (FIFO) without generating cash flow, keeps `costBasis` intact (so true invested principal isn't distorted), and increments `lot.taxAlreadyPaid` by `tax_amount`.
  - `COUPON`: Records realized income (`gross_amount`, `tax_amount`, net cash received).

- **`WEIGHTED_AVERAGE` (`ACAO`, `FII`, `ETF` — Receita Federal IRPF):**
  - Pools all brokers for the same asset into a single weighted average cost (_preço médio ponderado_).
  - `BUY`: Adds `gross_amount + fee_amount` to total cost basis and updates average cost.
  - `SELL`: Reduces quantity while keeping average cost per unit unchanged; realized gain = `gross_amount - fee_amount - (soldQty * avgCost)`.
  - `AMORTIZATION` (e.g., FII): Reduces total cost basis (and average cost per unit) by the amortized amount (floored at 0).
  - `DIVIDEND` / `JCP`: Records realized income (`gross_amount`, `tax_amount`, net cash received).
  - `SPLIT`: Multiplies quantity by `split_ratio` and divides average cost by `split_ratio` (total cost basis unchanged).

### 5.3 Marcação na Curva (Curve Valuation)

For each open Renda Fixa lot, accrues value across ANBIMA business days from `lot.date` to `asOfDate`:

- **`PRE`**: `balance * (1 + rate)^(du / 252)`
- **`CDI_PCT`**: compounds daily by `(1 + daily_cdi * pct)`
- **`CDI_PLUS` / `SELIC_PLUS`**: compounds daily by `(1 + daily_index) * (1 + spread)^(1 / 252)`
- **`IPCA_PLUS`**: compounds monthly inflation using `month - index_lag_months` pro-rata by business days in each calendar month, multiplied by `(1 + spread)^(du / 252)`
- **Coupons & Amortizations on the curve:** On any date $t$ where a `COUPON` or `AMORTIZATION` hits the ledger, the payout is deducted proportionally from the accruing curve balance of open lots on date $t$, and compounding continues on the remaining balance.
- **Stale / Offline Fallback:** If `index_rates` does not extend to `asOfDate`, the engine uses the last available rate (or `projection_assumptions`) for the missing tail and returns `{ isEstimated: true, dataAvailableUntil }`.

### 5.4 Marcação a Mercado (Market Valuation)

- Uses the most recent `market_valuations` snapshot on or before `asOfDate`:
  - `marketValue = openQuantity * latestMarketUnitPrice`
- For Renda Fixa, displays **Curva vs. Mercado** side-by-side (including the mark-to-market delta / ágio-deságio).

### 5.5 Tax Estimation (Bruto vs. Líquido)

- **`EXEMPT`** (CRI, CRA, LCI, LCA, Debênture Incentivada): `0%` IR.
- **`REGRESSIVE_RF` / `FUND_LONG` / `FUND_SHORT`** (CDB, Tesouro/NTNs, Debênture comum, Fundos): Applied per open lot based on calendar days held (`asOfDate - lot.date`):
  - `<= 180 days`: `22.5%`
  - `181 – 360 days`: `20.0%`
  - `361 – 720 days`: `17.5%` (`20.0%` floor for `FUND_SHORT`)
  - `> 720 days`: `15.0%` (`20.0%` floor for `FUND_SHORT`)
  - _(Note: Regressive `< 30 days` IOF is intentionally out of scope for now.)_
- **Formula per lot:**
  - `taxableGain = max(0, currentValue + lot.taxAlreadyPaid - remainingCostBasis)`
  - `estimatedIr = max(0, taxableGain * irRate - lot.taxAlreadyPaid)`
  - For regular Renda Fixa (`taxAlreadyPaid = 0`), this reduces to `max(0, currentValue - remainingCostBasis) * irRate`. For Fundos with `COME_COTAS`, it avoids double-taxing already-paid come-cotas _and_ still computes the exact regressive bracket differential (e.g., 22.5% vs. 15%) if redeemed early.
- Yields both **Líquido na Curva** and **Líquido a Mercado**.

### 5.6 Projections & Return Metrics

- **Projection to Maturity:** Projects current curve balance forward from today to `maturity_date` (or a user-selected target date) using `projection_assumptions` and ANBIMA business days, showing both projected gross and net values.
- **Key Metrics (per asset & consolidated portfolio):**
  - **Total Investido** (initial capital & remaining principal after amortizations)
  - **Valor Atual** (Curva & Mercado — Bruto & Líquido)
  - **Lucro em Aberto** (Unrealized gain — Curva & Mercado)
  - **Caixa Recebido** (Cupons + Amortizações + Dividendos/JCP)
  - **Lucro Total** (`Valor Atual + Caixa Recebido + Vendas - Compras - Taxas/IR`)
  - **TIR / XIRR** (annualized internal rate of return across exact dated cash flows)

---

## 6. External Index Sync (BCB SGS)

Free, unauthenticated JSON API from Banco Central do Brasil (`api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json&dataInicial=DD/MM/YYYY&dataFinal=DD/MM/YYYY`):

| Index     | BCB SGS Series | Frequency | Raw BCB Unit                    | Normalized Stored Unit           |
| --------- | -------------- | --------- | ------------------------------- | -------------------------------- |
| **CDI**   | `12`           | Daily     | `%` per day (e.g. `"0.043739"`) | Decimal fraction (`value / 100`) |
| **SELIC** | `11`           | Daily     | `%` per day                     | Decimal fraction (`value / 100`) |
| **IPCA**  | `433`          | Monthly   | `%` per month (e.g. `"0.56"`)   | Decimal fraction (`value / 100`) |

_(Note: IGP-M is not planned for now.)_

**Implementation requirements (handling BCB quirks):**

- **Chunked queries:** Always pass explicit `dataInicial` / `dataFinal` in `DD/MM/YYYY` format and split ranges into **2-year windows** to avoid BCB timeouts and 10-year window rejections on daily series.
- **Normalization on ingest:** Parse `DD/MM/YYYY` → `YYYY-MM-DD` and divide `valor` by `100` using `Decimal` before inserting into `index_rates`.
- **Delta sync & offline resilience:** Triggered manually via UI ("Sincronizar Índices BCB") or `POST /api/sync/bcb`. Fetches only from the last stored date (or earliest transaction date if empty). Network errors are caught cleanly without blocking app usage.

---

## 7. Project Structure

```text
crivo/
├── docs/
│   └── HIGH-LEVEL-DESIGN.md
├── drizzle/                      # Generated SQLite migrations
├── src/
│   ├── lib/
│   │   ├── finance/              # Pure calculation engine (100% unit-tested)
│   │   │   ├── decimal.ts        # Decimal helpers & BRL/percent formatters
│   │   │   ├── calendar.ts       # ANBIMA 252 business days & Brazilian holidays
│   │   │   ├── ledger.ts         # LOT_FIFO & WEIGHTED_AVERAGE replay
│   │   │   ├── curve.ts          # Marcação na Curva (PRE, CDI, SELIC, IPCA)
│   │   │   ├── tax.ts            # Regressive IR estimation
│   │   │   ├── projection.ts     # Forward value projections to maturity
│   │   │   └── xirr.ts           # Annualized IRR across dated cash flows
│   │   ├── server/
│   │   │   ├── db/
│   │   │   │   ├── index.ts      # better-sqlite3 + Drizzle connection
│   │   │   │   └── schema.ts     # Drizzle table definitions
│   │   │   └── bcb/
│   │   │       └── sync.ts       # Chunked BCB SGS fetcher & local cache updater
│   │   └── components/           # Reusable Svelte 5 rune components
│   ├── routes/
│   │   ├── +layout.svelte        # App shell, nav, sync status indicator
│   │   ├── +page.svelte          # Consolidated Portfolio Dashboard
│   │   ├── assets/
│   │   │   ├── +page.svelte      # Asset list & creation
│   │   │   └── [id]/+page.svelte # Asset detail (Curva vs Mercado, lots, ledger, projection)
│   │   ├── ledger/+page.svelte   # Global transaction log & quick entry
│   │   ├── valuations/+page.svelte # Batch market PU / price updates
│   │   ├── settings/+page.svelte # Brokers, BCB Sync, Projection Assumptions
│   │   └── api/sync/bcb/+server.ts
│   └── app.css                   # Design tokens & base plain CSS
├── drizzle.config.ts
├── package.json
└── vitest.config.ts
```

---

## 8. Phased Implementation Roadmap (10 Vertical Phases)

1. **Phase 1 — Project Scaffold & Tooling**
   - Initialize SvelteKit v2 (Svelte 5 pure runes) + TypeScript + `pnpm` + `git` + Vitest + `decimal.js`.
   - Set up `src/lib/finance/decimal.ts`, base plain CSS design tokens (`app.css`), and minimal app layout shell.
2. **Phase 2 — SQLite & Drizzle Schema**
   - Configure `better-sqlite3` + Drizzle ORM and implement all tables (`brokers`, `assets`, `fixed_income_terms`, `transactions`, `market_valuations`, `index_rates`, `projection_assumptions`).
   - Generate initial migration and add DB integration smoke tests.
3. **Phase 3 — ANBIMA Calendar & BCB SGS Sync**
   - Implement & unit-test `calendar.ts` (252 business days + fixed/movable Brazilian holidays).
   - Implement chunked BCB SGS sync (`sync.ts`, `POST /api/sync/bcb`) with `/ 100` normalization and offline resilience.
   - Build the Settings page to manage Brokers, trigger BCB sync, view last-synced dates, and edit global Projection Assumptions.
4. **Phase 4 — Renda Fixa Core Engine (Thin Slice)**
   - Implement & unit-test `LOT_FIFO` ledger replay (`BUY`, `SELL`, `COUPON`, `AMORTIZATION`, `MATURITY`).
   - Implement & unit-test Curve valuation for `PRE`, `CDI_PCT`, and `IPCA_PLUS` (including `index_lag_months`, coupon/amortization deductions, and stale/offline fallback).
5. **Phase 5 — Renda Fixa CRUD & Asset Detail UI (First Vertical Slice)**
   - Build forms/pages to create Renda Fixa Assets, log Ledger transactions, and record Market Valuations.
   - Build the **Asset Detail page** showing **Curva vs. Mercado**, open lots, cash flows received, and amortization-safe returns.
   - _Validation milestone:_ Enter real CRAs/NTNs/CDBs and cross-check numbers against broker statements before expanding scope.
6. **Phase 6 — Remaining Indexers & Regressive IR (Bruto vs. Líquido)**
   - Add `CDI_PLUS` and `SELIC_PLUS` to the curve engine with unit tests.
   - Implement `tax.ts` (regressive IR per lot for `REGRESSIVE_RF`, `0%` for `EXEMPT`) and display **Bruto vs. Líquido** across the Asset Detail page.
7. **Phase 7 — XIRR & Forward Projections**
   - Implement & unit-test `xirr.ts` (annualized IRR over exact dated cash flows) and `projection.ts` (forward curve value to maturity using global assumptions + ANBIMA business days).
   - Add the Projection section and XIRR metric to the Asset Detail page.
8. **Phase 8 — Consolidated Portfolio Dashboard**
   - Build the main Dashboard (`+page.svelte`) aggregating Total Investido, Curva vs. Mercado, Bruto vs. Líquido, Lucro em Aberto & Total, Portfolio XIRR, and allocation breakdowns (by asset class, indexer, and maturity).
9. **Phase 9 — Renda Variável & Fundos**
   - Implement & unit-test `WEIGHTED_AVERAGE` cost basis (Preço Médio Ponderado) for Ações, FIIs, and ETFs (`BUY`, `SELL`, `AMORTIZATION`, `DIVIDEND`, `JCP`, `SPLIT`).
   - Implement `COME_COTAS` handling for Fundos (`LOT_FIFO`).
   - Extend Asset creation, Ledger entry, Asset Detail, and Dashboard views to cover all asset classes.
10. **Phase 10 — Batch Valuations & Polish**
    - Build `/valuations` for fast batch updating of Market PUs / prices across all open positions.
    - Polish stale-data warnings, empty states, form validation, and UX rough edges.
    - _(Post-v1 backlog: bank statement / nota de corretagem parsers, CSV import/export, Tesouro Direto PU sync, predictive payment schedules.)_
