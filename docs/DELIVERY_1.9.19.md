# leoGoldX 1.9.19 — Quantitative validation & Demo protocol

## Base
Built from `LEOGOLDX_1.9.18_RESUMABLE_GLOBAL_HISTORY_TERMUX.zip`.

## Added
- `public/quantitative-validation.js`: rolling-window regime-break detection, deduplicated settled-trade metrics, walk-forward robustness gate, strategy invalidation guard and prospective-evidence gate.
- Forex execution rechecks the current M15 regime and a possible statistical break before any proposal request. Trend pullback is blocked in a range, mean reversion is blocked in a trend, unclassifiable regimes are blocked, and a detected regime shift invalidates the signal.
- Synthetic execution re-evaluates the strategy on fresh ticks and rejects extreme burst ratios before proposal.
- Both Forex and Synthetic execution now apply an additional minimum three-fold out-of-sample robustness check before requesting a proposal.
- PWA cache and build version updated to 1.9.19.
- Added tests for regime breaks, invalid OHLC, expectancy/profit factor/drawdown/Wilson interval, walk-forward consistency, invalidation, prospective evidence, and a simulated Deriv buy/open/settlement/accounting cycle.

## Metrics and evidence rules
- Trade metrics include only settled rows with certain accounting and unique contract IDs.
- Profit is normalized by stake; expectancy, profit factor, cumulative net units, max drawdown and Wilson 95% lower bound are reported by the pure research module.
- Walk-forward folds are treated as out-of-sample only when explicitly marked `selectedOnPastOnly`.
- Prospective evidence is separate from historical backtests. Open/unsettled contracts are excluded.

## Safety
- This version does not enable Real trading. Existing Demo-only and proposal/risk/one-position/uncertain-buy controls remain.
- The new test simulates Deriv protocol responses locally. It does not claim a remote authenticated Deriv Demo purchase or settlement was executed.

## Remaining external validation
A real Deriv Demo end-to-end run still requires the user's authenticated Demo session, Deriv's live market/catalogue/proposal responses, and an actual Demo contract settlement. This cannot be truthfully certified by offline automated tests alone.

## Visible statistics
The Global history panel now computes prospective Demo performance from the server journal, using the original entry stake and the settled net profit. It displays win rate, net expectancy per stake, profit factor, maximum drawdown and Wilson lower confidence bound for each period. Rows without a known positive stake or certain settled profit are excluded.
