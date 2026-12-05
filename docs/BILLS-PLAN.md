# Contas (Rateio Familiar) — Design & Phased Plan

## 1. Problem & Core Requirements

Crivo's **Contas** area models a monthly household and shared credit-card cost-splitting (_rateio_) workflow with configurable rules:

- **Configurable family participants**: Defaults to a family of 4, stored as tenant-scoped configurable members (soft-deactivatable to preserve historical audit trails).
- **Diverse expense types**:
  - **Household bills** (_Contas da casa_): Mostly recurring on fixed calendar days of the month (rent, electricity, water, internet), with either fixed or variable monthly amounts.
  - **Credit card expenses** (_Cartão_): Purchases on shared cards (e.g., _Cartão XP_) that may be **personal** (100% on one member), **family-wide** (all active members), **subset** (selected participants only, e.g., everyone except the brother for his gift), or **installment purchases** (_parceladas_).
  - **Direct / VR / VA expenses** (_Abates_): Purchases paid directly out of pocket or with a benefit card (e.g., VR/VA) for family consumption — the payer fronts the cost and gets credited (_abatido_) against their final bill.
  - **Extra cash inflows** (_Reembolsos / Créditos_): Refunds or inflows belonging to the family (e.g., _convênio_ reimbursing part of a past medical bill), credited directly in the cycle to reduce shared obligations while accounting for who holds the cash.
- **Manually closed monthly cycles**: The _rateio_ normally closes around day 1 referencing the prior month, but can be delayed (up to day 14+); cycles remain `OPEN` until manually closed and frozen into an immutable audit log.
- **Protective income cap**: Each member has a configurable cap percentage (`incomeCapPercent`). Monthly income is filled per member for every cycle (pre-filled from `defaultIncome`). When a member's net shared obligation exceeds `income × cap%`, the excess is capped off and redistributed iteratively across uncapped members. Personal expenses stay outside the cap.
- **Clear breakdown & settlement**: Shows per-person responsibility broken down by source/category, per-payment-method totals (e.g. _Cartão XP_ invoice split), _abates_, and minimal net settlement transfers ("who owes how much to whom/what").

---

## 2. Domain & Math Model (`src/lib/bills/`)

All rateio math lives in pure, DB/Svelte-free TypeScript under `src/lib/bills/` using `Decimal` (`decimal.js`, half-up rounding, integer-cent Largest Remainder allocation).

### Unified Entry Dimensions

- **`kind`**:
  - `HOUSEHOLD_BILL` — recurring or one-off household bill
  - `CARD_EXPENSE` — credit card purchase (personal, shared, subset, or installment slice)
  - `DIRECT_EXPENSE` — direct / VR / VA expense generating an automatic _abate_ for the payer
  - `CASH_INFLOW` — family reimbursement / cash inflow (`paidByMemberId` = who received the cash; `splitScope` forced to `SHARED`)
- **`splitScope`**: `'SHARED' | 'PERSONAL'` (separates cap-eligible shared obligations from buyer-only personal purchases)
- **`status`**: `'CONFIRMED' | 'PENDING'` (pending recurring bills awaiting monthly amount confirmation are excluded from active math and flagged)
- **`paidByMemberId`** + optional **`paymentMethodId`** (e.g., _Cartão XP_, _VR/VA_, _Conta Casa_)
- **`participants`**: `[{ memberId, weight }]` (defaults to `weight = 1` for equal `1/N` split; supports custom weights)

### 5-Stage Calculation Pipeline (External-Bill Pool Model)

```mermaid
flowchart TD
    A["1. Entry Allocation\nCent-exact Largest Remainder split\nExternal Bills (HOUSEHOLD_BILL, CARD_EXPENSE)\nvs. Direct Abates (DIRECT_EXPENSE) vs. CASH_INFLOW"] --> B["2. Net Shared Obligation\nsharedBeforeCap = sharedGross - inflowCredit"]
    B --> C["3. Iterative Income Cap\nIf sharedBeforeCap > income × cap%:\ncap member & redistribute excess to uncapped\n(repeats if another member hits cap)"]
    C --> D["4. Total Responsibility\ntotalResponsibility = sharedAfterCap + personalTotal"]
    D --> E["5. Abates & External Settlement\nnetBalance = totalResponsibility - totalAbates + cashInflowsReceived\n(Σ netBalance === totalExternalBills)\nFund cards/bills (owner-first) & excess-abate reimbursements"]
```

### Worked Example

4 members (`Alice`, `Bruno`, `Clara`, `Diego`) in a monthly cycle:

- Household bills (`R$ 2.000,00`, Conta Casa, all 4) → `R$ 500,00` each.
- _Cartão XP_ (`R$ 450,00` total, owned by `Alice`):
  - Family coffee (`R$ 200,00`, all 4) → `R$ 50,00` each.
  - Gift for `Diego` (`R$ 150,00`, `Alice, Bruno, Clara` only) → `R$ 50,00` each for `Alice, Bruno, Clara`.
  - Personal purchase for `Diego` (`R$ 100,00`, `PERSONAL`) → `R$ 100,00` on `Diego` (outside cap).
- _VR/VA_ (`DIRECT_EXPENSE` paid by `Bruno`): Grocery run (`R$ 400,00`, all 4) → `R$ 100,00` each; `Bruno` earns a `-R$ 400,00` **abate**.
- _Convênio_ refund (`CASH_INFLOW`, `R$ 200,00`, received by `Alice`, all 4) → `-R$ 50,00` credit each; `Alice` holds `+R$ 200,00` cash.

1. **Shared before cap**: `Alice, Bruno, Clara = R$ 650,00` each; `Diego = R$ 600,00`.
2. **Protective income cap**: `Diego` has `R$ 1.200,00` income and `30%` cap (`R$ 360,00` limit) → `Diego` is capped at `R$ 360,00` (`-R$ 240,00` relief); `R$ 240,00` redistributes equally (`+R$ 80,00` each → `R$ 730,00` for `Alice, Bruno, Clara`).
3. **Personal add-on**: `Diego` adds `R$ 100,00` personal → `Diego` total responsibility = `R$ 460,00`.
4. **Abates, Cash Held & Final Payments (funding `R$ 2.450,00` in external bills)**:
   - `Alice`: `730 - 0 (abates) + 200 (convênio cash) = R$ 930,00` to pay toward bills/card
   - `Bruno`: `730 - 400 (VR/VA abate) = R$ 330,00` to pay toward bills/card
   - `Clara`: `730 - 0 = R$ 730,00` to pay toward bills/card
   - `Diego`: `460 - 0 = R$ 460,00` to pay toward bills/card
   - Sum of `netBalance` = `R$ 2.450,00` = _Conta Casa_ (`R$ 2.000,00`) + _Cartão XP_ (`R$ 450,00`). (If any member's VR/VA abate exceeded their entire bill, their negative `netBalance` triggers a `MEMBER_REIMBURSEMENT` destination alongside external bills.)

---

## 3. Database Schema (`src/lib/server/db/schema.ts`)

All tables are tenant-scoped to `user_id` (`UserDb`), store monetary/weight/rate fields via `decimalText`, and use branded `IsoDate` (`YYYY-MM-DD`) and `YearMonth` (`YYYY-MM`):

| Table                                  | Purpose                                        | Key Columns                                                                                                                                                                                                                                        |
| -------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bill_members`                         | Configurable family members                    | `id`, `user_id`, `name`, `default_income`, `income_cap_percent`, `default_weight`, `active`, `notes`                                                                                                                                               |
| `bill_payment_methods`                 | Cards, VR/VA, bank accounts, cash              | `id`, `user_id`, `name`, `kind`, `owner_member_id`, `closing_day`, `due_day`, `active`, `notes`                                                                                                                                                    |
| `bill_recurring_templates`             | Recurring household bill templates             | `id`, `user_id`, `name`, `due_day`, `amount_mode` (`FIXED` \| `VARIABLE`), `default_amount`, `payment_method_id`, `paid_by_member_id`, `active`                                                                                                    |
| `bill_recurring_template_participants` | Default participants/weights per template      | `template_id`, `member_id`, `weight`                                                                                                                                                                                                               |
| `bill_cycles`                          | Monthly rateio cycles (manually closed)        | `id`, `user_id`, `reference_month`, `status` (`OPEN` \| `CLOSED`), `closed_date`, `closed_at`, `notes`                                                                                                                                             |
| `bill_cycle_members`                   | Per-cycle income, cap %, and participation     | `cycle_id`, `member_id`, `income`, `income_cap_percent`, `participates`                                                                                                                                                                            |
| `bill_installment_plans`               | Parent metadata for _parceladas_ purchases     | `id`, `user_id`, `description`, `total_amount`, `installment_count`, `purchase_date`, `first_reference_month`, `payment_method_id`, `paid_by_member_id`                                                                                            |
| `bill_entries`                         | Unified monthly ledger entries                 | `id`, `user_id`, `reference_month`, `kind`, `split_scope`, `status`, `description`, `date`, `amount`, `payment_method_id`, `paid_by_member_id`, `installment_plan_id`, `installment_number`, `installment_total`, `recurring_template_id`, `notes` |
| `bill_entry_participants`              | Weighted participants per entry                | `entry_id`, `member_id`, `weight`                                                                                                                                                                                                                  |
| `bill_cycle_snapshots`                 | Immutable JSON audit snapshot written on close | `cycle_id` (PK), `snapshot_json`, `created_at`                                                                                                                                                                                                     |

Storing `reference_month` directly on `bill_entries` lets multi-month installment plans materialize all future monthly slices immediately without creating premature empty cycles; when a future cycle opens, its installment slices are already in place alongside auto-instantiated recurring bills.

---

## 4. Route & Topbar Navigation Structure (`Contas` Area)

| Route                 | Topbar Tab       | Purpose                                                                                                                                           |
| --------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/bills`              | **Rateio**       | Active monthly cycle workspace: quick entry registration, per-cycle member incomes/caps, live breakdown, settlement transfers, close-cycle action |
| `/bills/recurring`    | **Contas Fixas** | Manage recurring household bills, due dates, fixed vs. variable mode, and default splits                                                          |
| `/bills/installments` | **Parcelas**     | Manage active & upcoming installment plans (_parceladas_) across future months                                                                    |
| `/bills/history`      | **Histórico**    | Audit log of closed rateios (`/bills/history/[month]` opens the immutable snapshot)                                                               |
| `/bills/settings`     | **Cadastros**    | Configure family members and payment methods                                                                                                      |

---

## 5. Phased Implementation Roadmap

### [x] Phase 1 — Foundation: Pure Engine, Schema & Cadastros (`/bills/settings`)

- Pure domain & math engine (`src/lib/bills/`: `types.ts`, `year-month.ts`, `split.ts`, `cap.ts`, `settlement.ts`, `installments.ts`, `rateio.ts`, `labels.ts`) + unit tests.
- Dependency boundaries in `.dependency-cruiser.ts` (`bills-pure-runtime`, `ui-components-domain-agnostic`).
- Drizzle schema for all 10 `bill_*` tables + SQLite migration (`drizzle/0013_add_bills_domain.sql`) + schema test (`tests/bills/schema.test.ts`).
- Tenant-scoped server CRUD (`src/lib/server/bills/settings.ts`) + integration test (`tests/bills/settings.test.ts`).
- Contextual `Contas` topbar navigation + `/bills/settings` UI.

### [x] Phase 2 — Core Monthly Rateio Workspace (`/bills`)

- Cycle lifecycle & workspace loader (`src/lib/server/bills/cycles.ts`) and entry CRUD (`src/lib/server/bills/entries.ts`) + integration tests (`tests/bills/cycles.test.ts`).
- Cycle onboarding & month switching (`?month=YYYY-MM`), per-cycle member income/cap editing (`CycleMembersCard.svelte`).
- Entry creation/editing (`EntryForm.svelte`) with auto-selected payer from payment method, fast participant presets (**Todos**, **Pessoal**, **Inverter**), and optional custom weights.
- Live evaluation (`RateioSummarySection.svelte`: itemized per-member cards, VR/VA abates, protective cap adjustments, **Acerto Final** with `Simplificado` person-to-person Pix transfers netting owned external bills vs. `Por destino` per-bucket breakdown + cross-bucket adjustments, and **Resumo por Meio de Pagamento**) + searchable/filterable/sortable ledger (`EntriesTableCard.svelte`).

### [x] Phase 3 — Installments (_Parcelas_) & Recurring Household Bills

- **Installments (_Parcelas_)**:
  - Extend `EntryForm.svelte` & `createEntry` server action with an optional `Parcelas (1x..N)` selector and auto-suggested starting month based on the selected card's `closingDay` (`suggestReferenceMonth`).
  - Persist parent `bill_installment_plans` row and materialize all `N` monthly `bill_entries` slices using `generateInstallmentSchedule`, copying the selected `participants` onto each slice.
  - Add `/bills/installments` route + topbar tab showing active installment plans, remaining balance, monthly future commitment breakdown, and edit/cancel support for future open slices.
- **Recurring Household Bills (_Contas Fixas_)**:
  - Server CRUD for `bill_recurring_templates` + `bill_recurring_template_participants`.
  - Add `/bills/recurring` route + topbar tab to configure recurring bills (name, due day, `FIXED` vs. `VARIABLE`, default amount, payment method, payer, default participants/weights).
  - Auto-instantiate active recurring templates when `openBillCycle` opens a new cycle (`FIXED` → `CONFIRMED` with `defaultAmount`; `VARIABLE` → `PENDING` with `defaultAmount ?? 0` or prompt), plus a quick inline confirmation action on `/bills` for `PENDING` bills (and an optional "Sincronizar contas fixas" button for already-open cycles when a new recurring template is added mid-month).

### [x] Phase 4 — Manual Cycle Closing, Immutable Audit Log & History

- **Manual Closing (`Fechar Rateio`)**:
  - Server workflow validating no `PENDING` entries remain (or explicit confirmation/block) and checking `allMembersCapped` / missing incomes warning before closing.
  - Records `closedDate` (user-selectable, e.g., day 1 through day 14+), `closedAt`, sets `status = 'CLOSED'`, and writes the frozen `evaluateCycleRateio` result + itemized `entries` + `cycleMembers` into `bill_cycle_snapshots`.
- **Audit Log & History (`/bills/history` & `/bills/history/[month]`)**:
  - Add **Histórico** topbar tab listing all closed cycles with closing date, total shared/personal spend, capped members badges, and settlement summary.
  - Detail view `/bills/history/[month]` rendering directly from `bill_cycle_snapshots` (so future member/payment-method edits never alter closed audits), plus a **Copiar resumo** plain-text summary generator for sharing with the family.

---

## 6. Verification Strategy

Every phase runs the full verification suite before completion:

```bash
pnpm format && pnpm lint && pnpm check && pnpm test && pnpm build
```

- **Pure math unit tests** (`src/lib/bills/*.test.ts`): Cent rounding invariants, subset splits, VR/VA abates, convênio cash inflows, multi-round cascading income caps, all-capped warnings, and year-boundary installment schedules.
- **SQLite integration tests** (`tests/bills/*.test.ts`): Migration integrity, foreign-key cascades, tenant isolation across users, recurring template instantiation, installment materialization, and closed-cycle immutability.
