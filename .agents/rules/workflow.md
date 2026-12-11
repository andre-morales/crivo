# Agent Workflow

Project overview and setup: `README.md`. File-by-file module map: `docs/ARCHITECTURE.md`. Design rationale: `docs/DESIGN.md`.

- **Reuse before reimplementing:** Before writing a new helper, type, UI component, or SCSS class, check `docs/ARCHITECTURE.md` (and search `src/`) for something equivalent, then reuse or extend it. Update `docs/ARCHITECTURE.md` whenever files are added, moved, or removed.
- **Refactor freely for clarity:** This is an active local prototype. Prefer clean, direct changes across backend, schema, and frontend over workarounds, backwards-compatibility shims, or data-preservation compromises. Don't complicate plans or migrations to preserve/backfill rows currently stored in `data/crivo.db`—when wiping affected tables yields a simpler schema or architecture, clear them in the migration (deleting child rows explicitly, since `runMigrations` runs with `PRAGMA foreign_keys = OFF`).
- **Defer trade-offs to the planner:** In orchestrator (plan/execute) mode, the executor should hand back to the planner rather than improvise, especially when it is about to duplicate code, logic, or an existing type, or reach for typing workarounds (`Omit<...>`, `Pick<...>`, broad casts).
- **Lockstep phased plans for large features:** For multi-part features spanning backend, schema, and UI, split implementation plans into self-contained, `pnpm verify`-green phases (no dead exports tripping `knip` between phases) with explicit stop gates — execute only one phase per user command so each layer can be validated incrementally.
- **Explain concrete trade-offs in design questions:** When presenting architectural options (e.g., `/plan`, `/grill-me`), briefly show concrete call sites and key trade-offs for each option before asking the user to choose.

## Verification

Before finishing code changes, run:

```bash
pnpm verify   # format → lint (prettier, eslint, depcruise, knip, jscpd) → check → test → build
```

It stops at the first failure. Fix the issue, then rerun just that step (`pnpm lint`, `pnpm check`, `pnpm test`, `pnpm build`) before running `pnpm verify` again.

## Architecture Analysis (Before Large Refactors)

Before planning or executing cross-cutting refactors, run:

```bash
pnpm analyze:arch   # writes gitignored reports to .analysis/
```

Start with `.analysis/SUMMARY.md` (LOC hotspots, coupling hubs, cognitive complexity, FTA maintainability, over-abstraction candidates, near-miss duplication) and `.analysis/skeleton.md` (Tree-sitter compressed API surface of `src/`) before opening full source files.
