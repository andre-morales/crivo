# Testing

- **Test layout:** Unit tests sit next to pure modules (`src/**/*.test.ts`). Integration tests (SQLite, BCB sync, server workflows) live in `tests/**/*.test.ts`.
- **Test through the public API:** Don't export internals for tests (see "Minimal exports" in `code-style.md`).
- **No test leakage into production signatures:** Never add test-only DI parameters (e.g., `fetchFn`, `todayIso`, `timeoutMs`) to production functions. Use Vitest spies (`vi.spyOn`) and fake timers (`vi.useFakeTimers`) instead.
