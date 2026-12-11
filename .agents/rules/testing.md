# Testing

- **Test layout:** Unit tests sit next to pure modules (`src/**/*.test.ts`). Integration tests (SQLite, BCB sync, server workflows) live in `tests/**/*.test.ts`.
- **Test through the public API:** Don't export internals for tests (see "Minimal exports" in `code-style.md`).
- **Cleanest production API first — tests adapt:** Never add test-only DI parameters (e.g., `fetchFn`, `todayIso`, `timeoutMs`) or thread SvelteKit request objects (`cookies`, `url`, `event`) solely to simplify unit testing. Design for the cleanest production call site and adapt tests with `vi.spyOn`, `vi.useFakeTimers`, or `vi.mock('$app/server', ...)`.
- **Vitest & ESLint hygiene:** Use `.toThrow(...)` instead of deprecated `.toThrowError(...)`. Inside `vi.mock(..., async (importOriginal) => ...)`, type `importOriginal<typeof Mod>()` via a top-level `import type * as Mod from '...'` (not inline `import('...')`), and add explicit `public` modifiers on mock class properties and constructors.
