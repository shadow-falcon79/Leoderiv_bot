> **Archive historique — cette livraison est remplacée par 1.9.23.** Les règles de démarrage automatique, de timer 6 h et de retry 5 min décrites ci-dessous ne sont plus celles du code actuel. Voir `DELIVERY_1.9.23.md` pour le comportement corrigé.

# leoGoldX 1.9.21 — Server Global Research Worker

## Problem #1 addressed
The autonomous Global Research cycle no longer depends on the PWA/browser visibility timer. `server.mjs` owns a `GlobalResearchWorker` process and starts it when the local server starts.

## Worker behavior
- Connects to the public Deriv WebSocket endpoint.
- Discovers Synthetic symbols from `active_symbols`.
- Queries `contracts_for` for each configured market and uses the project's normalized contract adapters.
- Forex: fetches M1/M5/M15 candles for EUR/USD, USD/JPY and GBP/USD; runs the existing Forex strategy/contract backtests.
- Synthetic: fetches recent ticks for Volatility 50, Volatility 100 and Step Index; runs compatible Synthetic strategies and contract research within the project's static duration whitelist and Deriv-provided contract bounds.
- Stores worker status and last/partial report in `data/global-research-worker-state.json`.
- Runs a successful cycle every 6 hours; retries an error/partial cycle after 5 minutes.
- Exposes local status/start/stop endpoints.
- No account token, buy request, or execution authority is used by the worker.

## Endpoints
- `GET /api/global-research-worker/status`
- `POST /api/global-research-worker/start`
- `POST /api/global-research-worker/stop`

Mutating endpoints retain the existing local-origin/CSRF protections.

## Known limits (not hidden)
- This is a server-side worker in the same Termux Node process, not an Android foreground service. Android may suspend/kill Termux or network access; battery optimization and wake lock may reduce, but cannot eliminate, that risk.
- Checkpointing currently records completed markets/partial results. It does not yet resume at the exact strategy-contract-duration row; that is Problem #2.
- Research output is not yet unified into the correct cumulative quantitative ledger; that is Problem #3.
- The Forex backtest still does not model exact historical payout, proposal price, spread/latency; Synthetic payout economics are not reconstructed from historical ticks. Results remain research-only.
- Deriv public WebSocket connectivity could not be verified in this build environment. Validate the worker status on the user's Termux network.
- No live Demo purchase or settlement was executed.

## Validation
- JavaScript syntax checks passed.
- `npm run check`: 270 tests passed, 0 failed.
- This is local automated validation, not proof of external Deriv connectivity or profitability.
