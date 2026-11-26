# Crivo — Future Ideas & Deferred Enhancements

Ideas discussed during development that are intentionally deferred so the current prototype stays focused and simple.

## 1. Shadow Portfolio ("E se tudo tivesse ido pro CDI?")

A money-weighted counterfactual simulator complementing the Dashboard's Time-Weighted Return (TWR / _Cota da Carteira_) benchmark chart:

- Replay every real portfolio cash flow (`BUY` as deposit; `SELL`, `MATURITY`, `COUPON`, `DIVIDEND`, `JCP`, `AMORTIZATION` as withdrawals) into a simulated 100% **CDI**, **Selic**, or **IPCA + X%** account.
- Compare resulting R$ wealth, net return, and XIRR against the actual portfolio to answer _"did my timing + asset selection beat a passive CDI CDB?"_.

## 2. External Market Benchmarks (`IBOV`, `IFIX`, `S&P 500`)

Activate the `STUB` entries already registered in `src/lib/finance/benchmarks.ts`:

- Connect an external market data provider (e.g., B3 / Yahoo Finance / brapi) to fetch daily total-return or price series for `IBOV`, `IFIX`, and `S&P 500`.
- Cache fetched index levels in SQLite and render them as toggleable lines in `PerformanceChartCard.svelte`.

## 3. Batch Valuations (`/valuations`)

Restore the dedicated `/valuations` route for fast batch updating of Market PUs and quotes across all open positions (Renda Fixa, FIIs, ETFs, Fundos, Ações) from a single table.
