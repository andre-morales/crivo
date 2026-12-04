# Stack & Framework

- **Svelte 5 (pure runes):** Use `$props()`, `$state()`, `$derived()`, and `{@render children()}` snippets only. No legacy Svelte 4 syntax.
- **SvelteKit 3:** Use `#lib/*` subpath imports (not `$lib`) and `Response.json()` (not the deprecated `json()`), and configure adapters in `vite.config.ts`. Never import `#lib/server/*` runtime values into browser components (`import type` only).
- **Zod v4:** Use modern idioms: `z.iso.date()`, `z.coerce.number()`, `{ error: ... }` (not `{ message: ... }`), plain-string `ctx.addIssue('...')`, and `.refine(...)` over manual `superRefine`/`addIssue` where possible. Build optional primitives on top of the base/required schemas in `src/lib/server/forms.ts`. Don't hand-roll validation that Zod already covers.
- **Schema placement:** Keep form schemas out of `+page.server.ts` and `mutations.ts`. Single-route schemas go next to the route (`src/routes/<route>/schemas.ts`). Shared domain schemas go in per-entity files under `src/lib/server/<domain>/schemas/` (e.g., `assets.ts`, `transactions.ts`, `valuations.ts`).
- **Component placement:** Single-route page fragments sit next to their route (`src/routes/<route>/`). Shared components go under `src/lib/components/`, split into `ui/` (domain-agnostic primitives) and domain folders (`auth/`, `charts/`, `format/`, `portfolio/`).
- **Styling:** Plain CSS using the tokens and utility classes from `src/app.css`.
- **Accessibility is out of scope:** Don't add ARIA attributes (`aria-*`, `role`, screen-reader labels) or other a11y scaffolding. It will be done later against a dedicated guideline.
- **Persistence choices are intentional:** Multi-user auth with `UserDb` tenant scoping and SQLite-backed UI state (`ui_state`, `/api/ui-state`) are deliberate. Don't replace them with single-user shortcuts or `localStorage` (see `docs/DESIGN.md` §Multi-User Auth and §SQLite-Backed UI State).
