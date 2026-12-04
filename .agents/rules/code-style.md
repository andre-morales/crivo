# Code Style

- **Top-down function ordering (stepdown rule):** Put the main public exported functions and interfaces at the **top** of each file. Internal helpers follow below, from highest-level down to lowest-level utilities at the bottom.
- **Small, focused functions:** Split distinct responsibilities into small, readable helpers instead of large monolithic functions.
- **JSDoc everywhere:** Give every function (exported or not) and every exported interface a concise JSDoc comment. Explain non-obvious algorithms inline.
- **Narrow module scope:** Keep each file to one concern (e.g., date/formatting helpers separate from sync or business logic; one class per file). Prefer several small focused modules over one large file kept to save imports.
- **No barrel `index.ts` files:** Import from the concrete module (e.g., `assets/ledger/lot-fifo`, `schemas/assets`).
- **Minimal exports:** Only `export` what another production module actually uses. Never export internal helpers just so tests can reach them.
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
