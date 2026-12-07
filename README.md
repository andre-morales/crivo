# Crivo

A local-first, SQLite-backed Brazilian portfolio tracker with first-class support for **Renda Fixa** (`CDB`, `LCI`, `LCA`, `CRI`, `CRA`, `TESOURO`, `DEBENTURE`, `DEBENTURE_INCENTIVADA`), alongside **FIIs**, **Ações**, **ETFs**, and **Fundos de Investimento**.

---

## Key Capabilities

### Ledger-First Portfolio Accounting

- **Investment-only event log:** Positions and performance are derived chronologically from `transactions` (`BUY`, `SELL`, `AMORTIZATION`, `COUPON`, `DIVIDEND`, `JCP`, `MATURITY`, `SPLIT`, `COME_COTAS`), with no broker cash-account friction.
- **Tax-accurate cost basis by asset class:**
  - **LOT FIFO** (`RENDA_FIXA`, `FUNDO`): Preserves purchase date and optional per-lot `contractedRate` for each `BUY`. Handles `AMORTIZATION` (reducing remaining cost basis proportionally without misreporting returned principal as a price drop) and `COME_COTAS` (reducing quota quantity FIFO while tracking `taxAlreadyPaid` so regressive IR avoids double taxation).
  - **Weighted Average Cost / Preço Médio Ponderado** (`ACAO`, `FII`, `ETF`): Pools cost basis across buys, adjusts quantities and average unit cost on `SPLIT`, and reduces cost basis on `AMORTIZATION`.
- **Dry-run ledger validation:** Mutations replay the affected asset's ledger before persisting so invalid disposals or negative balances are rejected cleanly.

### Renda Fixa Valuation, Tax & Projections

- **ANBIMA 252-day calendar:** Algorithmic Brazilian business-day and national holiday calendar (fixed holidays plus Easter-derived Carnival, Good Friday, and Corpus Christi, including Consciência Negra from 2024+).
- **Marcação na Curva (`PRE`, `CDI_PCT`, `CDI_PLUS`, `SELIC_PLUS`, `IPCA_PLUS`):** Segment-by-segment accrual across ANBIMA business days, honoring `indexLagMonths`, anniversary-day conventions, per-lot rate overrides, and mid-life `COUPON` / `AMORTIZATION` deductions on open lots.
- **Marcação a Mercado:** Side-by-side comparison against the latest `manual_valuations` or `cached_online_valuations` snapshot on or before `asOfDate` (with mark-to-market delta vs. curve and per-asset online quote opt-in for `FII`, `ETF`, and `ACAO`).
- **Bruto vs. Líquido (IR estimation):** Supports `EXEMPT`, `REGRESSIVE_RF` (`22.5%` → `20.0%` → `17.5%` → `15.0%`), `FUND_LONG`, `FUND_SHORT` (20% floor), `EQUITY`, and `FII`. _(Short-term `< 30 days` IOF and `IGP-M` are out of scope.)_
- **Forward projections:** Projects open Renda Fixa lots to maturity (or a custom target date) using user-editable macro assumptions (`CDI`, `SELIC`, `IPCA`).

### Consolidated Analytics & Multi-User Support

- **Dashboard (`/`):** Consolidated `Na Curva` vs. `A Mercado` and `Bruto` vs. `Líquido` KPIs, annualized **TIR / XIRR** (365-day calendar basis), allocation breakdowns (asset class, indexer, maturity buckets, and FGC/exempt vs. unprotected share), open-position table, and a daily **Total Return TWR (_Cota da Carteira_)** chart compared against `CDI`, `SELIC`, `IPCA`, and user-configured `market_benchmarks` (seeded with `^BVSP`, `XFIX11.SA`, `IVVB11.SA`).
- **Comparator (`/compare`):** Composable multi-select asset filtering, TWR & counterfactual R$ **Shadow Portfolio** (_"E se..."_) curves, and tenant-owned custom Yahoo benchmark management.
- **Asset & Ledger Management (`/assets`, `/assets/[id]`, `/ledger`):** Create/edit positions across all asset classes, filter by asset class/subtype/indexer, toggle and persist visible table columns and sort state, opt variable-income tickers into online Yahoo quote sync, inspect lot-level details, and log/edit/delete transactions and manual market snapshots.
- **Multi-user sessions:** SQLite-backed user registration, `scrypt` password hashing, sliding 30-day HTTP sessions (`/login`, `/register`, `/logout`), and per-user data isolation (`brokers`, `assets`, `transactions`, `manual_valuations`, `market_benchmarks`, `projection_assumptions`, `ui_state`).

---

## Tech Stack & Data Conventions

| Layer          | Choice                                          | Notes                                                             |
| -------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| **Frontend**   | **Svelte 5** + **SvelteKit 3** + SASS           | Uses SCSS tokens                                                  |
| **Charts**     | **Chart.js**                                    | Tree-shaken Doughnut & Line controllers                           |
| **Database**   | **SQLite** (`better-sqlite3`) + **Drizzle ORM** | WAL mode + foreign keys enabled; migrations in `drizzle/`         |
| **Math**       | **`decimal.js`**                                | Exact decimal strings (`TEXT`) in SQLite; lossless transport hook |
| **Validation** | **Zod v4**                                      | Per-entity and per-route `FormData` & API schemas                 |
| **Testing**    | **Vitest**                                      | Co-located unit tests + SQLite/sync integration tests in `tests/` |

- **Exact decimal storage:** All monetary amounts, quantities, PUs, and rates are stored in SQLite as exact decimal strings (`TEXT`) and evaluated in `decimal.js` (zero IEEE-754 floats in financial math).
- **Rate convention:** All rates are stored as decimal fractions (`7.5% a.a.` → `"0.075"`, `110% CDI` → `"1.10"`, daily CDI `0.043739%` → `"0.00043739"`).
- **Currency:** BRL only.

---

## External Market Data Sync

Cached market series live in SQLite (`index_rates` and `cached_online_valuations`) so calculations remain offline-resilient and fall back gracefully to user assumptions when series lag behind `asOfDate`.

| Source            | Series / Symbol                                                                                 | Trigger                                |
| ----------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| **BCB SGS**       | `CDI` (`12`), `SELIC` (`11`), `IPCA` (`433`)                                                    | Settings UI or `POST /api/sync/bcb`    |
| **Yahoo Finance** | Tenant `market_benchmarks` (seeded: `^BVSP`, `XFIX11.SA`, `IVVB11.SA`) + opted-in asset tickers | Settings UI or `POST /api/sync/market` |

BCB SGS queries automatically chunk date ranges into 2-year windows and normalize percentage responses (`/ 100`) before storage.

---

## Getting Started

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

- **Database path:** Defaults to `data/crivo.db`; override with `CRIVO_DB_PATH=/path/to/crivo.db`.
- **Production build:** `pnpm build` (outputs Node server via `@sveltejs/adapter-node`; preview with `pnpm preview`).

### Verification & Analysis Scripts

```bash
pnpm verify       # Everything below (except analyze:arch), stopping at the first failure
pnpm format       # Prettier write
pnpm lint         # Prettier check + ESLint + dependency-cruiser + Knip + jscpd
pnpm check        # svelte-kit sync + svelte-check
pnpm test         # Vitest unit & integration suite
pnpm build        # Production build
pnpm analyze:arch # On-demand advisory suite -> .analysis/SUMMARY.md & .analysis/skeleton.md
```

---

## Further Documentation

- **Conventions:** Coding and agent rules live in [`.agents/rules/`](.agents/rules/); the reasoning behind them is in [docs/DESIGN.md](docs/DESIGN.md).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — File-by-file map of `src/` and styling layers.
- [docs/FUTURE-IDEAS.md](docs/FUTURE-IDEAS.md) — Deferred ideas and potential extensions.
