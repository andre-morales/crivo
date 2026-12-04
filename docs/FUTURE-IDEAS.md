# Crivo — Future Ideas & Deferred Enhancements

Ideas discussed during development that are intentionally deferred so the current prototype stays focused and simple.

## 1. Shadow Portfolio ("E se tudo tivesse ido pro CDI?")

- Per-benchmark tax simulation (e.g., modeling 15% ETF capital gains IR or regressive RF IR inside shadow benchmark withdrawals in `Líquido` mode).

## 2. External Market Quote Sync (`FII`, `ETF`, `ACAO`)

- Validate Yahoo split-adjusted close behavior against a held asset with a split in its history before changing split transaction handling or importing split events. No suitable holding is currently available for this validation.

## 3. Batch Valuations (`/valuations`)

Restore the dedicated `/valuations` route for fast batch updating of Market PUs and quotes across all open positions (Renda Fixa, Fundos) from a single table.
