# Crivo — Project Conventions & Agent Guidelines

Project overview, domain design, and local setup live in `README.md`.
File-by-file module and styling map lives in `docs/ARCHITECTURE.md`.

## Code Structure & Style

- **Reuse before reimplementing:** Before writing a new helper, type, UI component, or CSS class, check `docs/ARCHITECTURE.md` (and search `src/`) to see if equivalent functionality already exists — reuse or extend it rather than duplicating. Keep `docs/ARCHITECTURE.md` updated whenever files are added, moved, or removed.
- **Refactor freely for clarity:** This is an active local prototype — prefer clean, direct changes across backend, schema, and frontend over workarounds or unnecessary backwards-compatibility shims.
- **Top-down function ordering (stepdown rule):** Place the flagship / public exported functions and interfaces at the **top** of each file, followed by internal helpers ordered downward from highest-level to lowest-level utilities at the bottom.
- **Small, focused functions:** Avoid large monolithic functions; split distinct responsibilities into small, readable helpers.
- **JSDoc on all functions:** Document both exported and non-exported functions with concise JSDoc comments, and explain non-obvious algorithms inline.
- **JSDoc on all exported interfaces:** Document all exported interfaces with concise JSDoc comments explaining what the interface does.
- **Narrow module scope:** Keep files tightly scoped to a single concern (e.g., date/formatting helpers separate from sync or business logic; one class per file). Prefer splitting responsibilities into small focused modules over keeping larger files just to reduce import count.
- **UI copy in templates, not TS constants:** Keep tooltip explanations and prose directly in `.svelte` HTML templates (using Svelte 5 snippets/children), not in `.ts` constant files.
- **No barrel `index.ts` files:** Import directly from the concrete module (e.g., `assets/ledger/lot-fifo`, `schemas/assets`) rather than adding re-export barrels.
- **Branded domain types:** For validated string/ID domain concepts (e.g., `IsoDate`, `MarketBenchmarkId`), declare a `unique symbol` brand (`declare const fooBrand: unique symbol; export type Foo = string & { readonly [fooBrand]: true };`) paired with a single validating/normalizing constructor (`toFoo(raw: string): Foo`). Apply the brand right at the boundaries — Drizzle `.$type<Foo>()` on schema columns and Zod `.transform(toFoo)` in form/API/UI-state schemas — and pass the branded type end-to-end rather than threading raw `string` values and branding late.
- **Language split:** Write code identifiers, JSDoc, and comments in English; keep all user-facing UI copy and form validation error messages in Portuguese (pt-BR).

## Testing & Design Hygiene

- **Test layout:** Keep unit tests co-located next to pure modules (`src/**/*.test.ts`) and integration tests (SQLite, BCB sync, server workflows) in `tests/**/*.test.ts`.
- **Minimal exports:** Do not `export` functions, constants, or types unless actually consumed by another production module — never export internal helpers solely so tests can call them directly; test them through the module's public API instead.
- **No test leakage into production signatures:** Do not add test-only DI parameters (e.g., `fetchFn`, `todayIso`, `timeoutMs`) to production functions; use Vitest spies (`vi.spyOn`) and fake timers (`vi.useFakeTimers`) instead.

## Stack & Domain Rules

- **Svelte 5 (pure runes):** Use `$props()`, `$state()`, `$derived()`, and `{@render children()}` snippets only — no legacy Svelte 4 syntax.
- **SvelteKit 3 conventions:** Use `#lib/*` subpath imports (not `$lib`), `Response.json()` (not deprecated `json()`), and configure adapters in `vite.config.ts`. Never import `#lib/server/*` runtime values into browser components (`import type` only).
- **Styling:** Plain CSS using tokens and utility classes from `src/app.css`.
- **Accessibility (out of scope):** Do not add ARIA attributes (`aria-*`, `role`, screen-reader labels, etc.) or a11y scaffolding. Accessibility is intentionally out of scope for now and will be implemented later against a dedicated guideline.
- **Exact decimal math:** Zero IEEE-754 floats for money, quantities, PUs, or rates. Use `decimal.js` helpers in `src/lib/finance/decimal.ts`, store exact decimal strings (`TEXT`) in SQLite, and store all rates as decimal fractions (`7.5%` → `"0.075"`, `110% CDI` → `"1.10"`).
- **Zod v4 form validation:** Use modern Zod v4 idioms (`z.iso.date()`, `z.coerce.number()`, `{ error: ... }` instead of deprecated `{ message: ... }`, plain-string `ctx.addIssue('...')`, and `.refine(...)` over manual `superRefine`/`addIssue` where possible). Build optional primitives on top of base/required schemas in `src/lib/server/forms.ts` and avoid hand-rolling validation Zod already covers.
- **Schema placement:** Keep form schemas out of `+page.server.ts` and `mutations.ts`. Co-locate single-route schemas alongside their route (`src/routes/<route>/schemas.ts`) and split shared domain schemas into per-entity files under `src/lib/server/<domain>/schemas/` (e.g., `assets.ts`, `transactions.ts`, `valuations.ts`).
- **Component placement:** Co-locate single-route page fragments directly alongside their route (`src/routes/<route>/`); place shared components under `src/lib/components/` split into `ui/` (domain-agnostic primitives) and domain folders (`auth/`, `charts/`, `format/`, `portfolio/`).
- **Layer boundaries:** Never import from `src/routes/` inside `src/lib/server/`; keep `src/lib/finance/` strictly pure TypeScript with zero database or Svelte runtime dependencies. Inside `src/lib/finance/`, enforce the 3-layer DAG (checked by ESLint `no-restricted-imports`): scope-agnostic root primitives (`*.ts`) → single-asset engines (`assets/**`, strictly 1 instrument) → multi-asset engines (`portfolio/**`, strictly N instruments).
- **Single-asset vs. portfolio naming:** Reserve `Asset` / `Position` strictly for single-instrument concepts (e.g., `LoadedAsset`, `AssetSnapshot`, `AssetHistoryInput`) and `Portfolio` strictly for multi-asset operations — avoid hybrid single-asset names like `LoadedPortfolioAsset` or `PortfolioAssetSnapshot`.
- **Finance cursors & valuation tracks:** Prefer dedicated monotonic cursor classes (`new ...Cursor(...)`) exposing `.sampleAt(targetDate: IsoDate)` (with JSDoc documenting carry-forward/advancement semantics), mark non-instantiable base classes `abstract`, model curve/market and gross/net series with `GrossNet<T>` / `ValuationTracks<T>` from `src/lib/finance/valuation.ts` rather than flat 4-field prefixes, and keep dual-basis (`curve` / `market`) summaries symmetrical as sibling nested objects sharing a common base valuation interface (with `market: ... | null` when unquoted — never flat `*Curve` fields next to a nested `market` object or non-null `market` objects wrapping nullable fields).
- **Multi-user auth (intentional):** SQLite-backed users, sessions, and `UserDb` tenant scoping are intentional so separate portfolios (e.g., family or demo accounts) can be hosted and demoed cleanly without sharing data.
- **SQLite-backed UI state (intentional):** Transient UI preferences (`ui_state`, `/api/ui-state`) are persisted in SQLite rather than `localStorage` so user preferences are available on SSR first render (avoiding layout/column flash) and stay synced across devices.

## Agent Workflow

- **Defer architectural & typing trade-offs to the planner:** When running in orchestrator (plan/execute) mode, the execution model should be proactive about handing back to the planner for guidance rather than improvising — especially whenever it finds itself duplicating code or logic, resorting to questionable typing workarounds like `Omit<...>` or `Pick<...>` or broad casts, or duplicating an interface or type that already exists elsewhere.
- **Explain concrete trade-offs in design questions:** When presenting architectural options (e.g., during `/plan` or `/grill-me`), briefly show concrete call sites and key trade-offs for each option before asking the user to choose.

## Verification

Before finishing code changes, verify formatting, linting, dead code, duplication, tests, types, and production build:

- Prettier (`./node_modules/.bin/prettier --write ...`)
- ESLint (`./node_modules/.bin/eslint .`)
- Knip (`./node_modules/.bin/knip`)
- jscpd (`./node_modules/.bin/jscpd`)
- Vitest (`./node_modules/.bin/vitest run`)
- Typecheck (`./node_modules/.bin/svelte-check --tsconfig ./tsconfig.json`)
- Build (`./node_modules/.bin/vite build`)
