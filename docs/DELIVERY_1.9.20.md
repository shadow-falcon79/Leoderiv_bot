# leoGoldX 1.9.20 — Resumable Global Research Cache

## Base
Built from `LEOGOLDX_1.9.19_QUANTITATIVE_VALIDATION_TERMUX.zip`.

## Main changes

- Added an account-partitioned append-only research cache on the Termux server (`data/global-research-cache.jsonl`).
- Research entries are keyed by engine, market, stable configuration key, SHA-256 data fingerprint and strategy implementation version.
- A completed configuration is reused when the exact research dataset and strategy version have not changed. A task that did not finish without writing its checkpoint is recalculated on the next scan; previously completed configurations are not needlessly rerun.
- Forex research uses completed UTC-day candles as its reproducible research sample, with the live signal and Deriv proposal still checked against fresh current data.
- Synthetic research is checkpointed by market/configuration/day; insufficient single-split samples are not cached so they can be retried when more ticks become available.
- Global snapshots now include all Forex contract/duration/direction backtest rows returned by the contract selector and all Synthetic contract research rows, not only live-eligible candidates.
- Historical evidence is deduplicated by the research-data fingerprint. Repeated snapshots of the same backtest no longer inflate the number of independent observations or make old evidence appear fresher.
- Forex contract-duration search includes 1, 3, 5 and 15 minutes.
- Synthetic Rise/Fall research supports 1 through 10 ticks when and only when the live `contracts_for` bounds permit the requested duration. These additional durations remain research-only until live Demo validation.
- Initial Forex history targets were raised to 50,000 M1 candles, 20,000 M5 candles and 10,000 M15 candles, subject to Deriv's actual historical availability and local storage. Synthetic tick archive reads up to 25,000 recent ticks.
- Cache data is isolated by selected Deriv account and stored separately from Demo trade outcomes.

## Manual scanner and Bot

- The manual scanner still refreshes market status, `contracts_for`, current signal and live proposals. Historical backtests are reused from the Global research cache when their exact fingerprint matches.
- Ranking uses historical snapshots for all four time windows and still refuses a recommendation if quantitative, out-of-sample, history, market or proposal conditions fail.
- The ticket remains the explicit approval boundary. The Bot must validate the actual strategy ID and engine definition and wait for a new signal plus a fresh Deriv proposal.
- No execution is enabled by research cache writes. Real-account orders remain blocked.

## Tests

`npm run check`: 269 automated tests pass, 0 fail in this build.

Tests include persistent cache idempotency, account isolation, new-fingerprint versioning, same-evidence deduplication, history duration whitelist, server security, existing strategy, ticket, Bot state-machine and Deriv execution-protocol simulations.

## Important limitations

- This is a resumable *completed-configuration checkpoint cache*, not a true per-trade incremental online backtester. A new daily research fingerprint causes the configuration's historical sample to be backtested again; repeated openings during the same stable research day reuse the saved result.
- The cache resumes between completed strategy/configuration jobs. An individual calculation interrupted before its checkpoint is saved must be recalculated.
- The first historical pull is bounded by the configured page and storage limits and by what Deriv returns; it is not an unlimited all-time archive. Market-history pages are committed after the paginated fetch completes; if connectivity fails mid-download before that commit, that unfinished download may be fetched again on restart (completed research configurations remain checkpointed).
- Synthetic tick research is day-checkpointed and uses the most recent archived sample available to the scanner; prospective validation remains necessary.
- All tests are local automated tests. No live Deriv Demo buy/settlement was executed in the development environment. Keep Demo execution disabled until the user's authenticated account completes the controlled end-to-end validation.
- A phone that kills Termux or Android background execution cannot continue work while the process is stopped. The persisted cache and market archive allow resumption after Termux is started again.
