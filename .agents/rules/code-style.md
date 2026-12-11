# Code Style

- **Top-down ordering (stepdown rule):** Put the main public exported interfaces and functions at the **top** of each file, ordered from highest-level down to lowest-level:
  - **Interfaces & types:** Order from the most encompassing/primary aggregate down to its smaller constituent types, with internal/raw row projections at the bottom (e.g., `AiConversation` → `AiConversationSummary` → `AiChatMessage` → `RawMessageRow`). Name the primary aggregate cleanly (`AiConversation`, not `AiConversationDetail`) when a smaller `Summary` variant exists.
  - **Functions:** Public exported entry points first, followed by internal helpers down to low-level utilities at the bottom.
- **Small, focused functions:** Split distinct responsibilities into small, readable helpers instead of large monolithic functions.
- **JSDoc & effect comments:** Give every exported function and every exported interface a concise JSDoc comment. Explain non-obvious algorithms inline, and add a brief comment above non-trivial `$effect` blocks stating what reactive state they depend on and why they run.
- **Narrow module scope:** Keep each file to one concern (e.g., date/formatting helpers separate from sync or business logic; one class per file). Prefer several small focused modules over one large file kept to save imports.
- **No barrel `index.ts` files:** Import from the concrete module (e.g., `assets/ledger/lot-fifo`, `schemas/assets`).
- **Minimal exports & ceremony:** Only `export` what another production module actually uses. Never export internal helpers just so tests can reach them, and never add test-only parameters — including optional/defaulted DI seams like `fetchImpl = fetch`, `fetchFn`, or `todayIso` — to production function signatures (tests must install mocks/spies via Vitest `vi.*`; see `testing.md`). Use one consistent name per concept across files and symbols (avoid synonym drift), skip speculative options or thin wrapper helpers until actual call sites earn them, and prefer small positional constructors (e.g., `toast(variant, message)`, `setFlashToast(variant, message)`) over repeating object-literal + `satisfies` options bags across routes.
- **Branded domain types:** For validated string/ID concepts (e.g., `IsoDate`, `MarketBenchmarkId`), declare a `unique symbol` brand together with a single validating/normalizing constructor:

  ```ts
  declare const fooBrand: unique symbol;
  export type Foo = string & { readonly [fooBrand]: true };
  export function toFoo(raw: string): Foo {
  	/* validate + normalize */
  }
  ```

  Brand at the boundaries (Drizzle `.$type<Foo>()` on columns, Zod `.transform(toFoo)` in form/API/UI-state schemas) and pass the branded type all the way through. Don't pass raw `string` around and brand late.

- **Language split:** Code identifiers, JSDoc, and comments in English. All user-facing UI copy and validation error messages in Portuguese (pt-BR).
- **UI copy in templates:** Keep tooltip explanations and prose in `.svelte` templates (Svelte 5 snippets/children), not in `.ts` constant files.
