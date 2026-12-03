# Crivo — Future Ideas & Deferred Enhancements

Ideas discussed during development that are intentionally deferred so the current prototype stays focused and simple.

## 1. Shadow Portfolio ("E se tudo tivesse ido pro CDI?")

Implemented in `Comparador` (`/compare`, `ComparisonChartCard.svelte`, and `calculatePortfolioComparison` in `src/lib/finance/performance.ts`): replays every real portfolio cash flow into built-in BCB benchmarks (`CDI`, `IPCA`, `SELIC`) and custom Yahoo Finance symbols (using the global pre-tax benchmark series for both `Bruto` and `Líquido` modes). Remaining future enhancement:

- Per-benchmark tax simulation (e.g., modeling 15% ETF capital gains IR or regressive RF IR inside shadow benchmark withdrawals in `Líquido` mode).

## 2. External Market Quote Sync (`FII`, `ETF`, `ACAO`)

The Yahoo Finance v8 driver (`src/lib/server/yahoo/`) and all three market benchmarks — `IBOV` (`^BVSP`), `IFIX` (`XFIX11.SA`), and `IVVB11` (`IVVB11.SA`) — are now live. Remaining extension:

- Yahoo daily close sync for opted-in `FII`, `ETF`, and `ACAO` assets is implemented, including per-asset and manual portfolio-wide sync actions.
- Validate Yahoo split-adjusted close behavior against a held asset with a split in its history before changing split transaction handling or importing split events. No suitable holding is currently available for this validation.

## 3. Batch Valuations (`/valuations`)

Restore the dedicated `/valuations` route for fast batch updating of Market PUs and quotes across all open positions (Renda Fixa, FIIs, ETFs, Fundos, Ações) from a single table.
