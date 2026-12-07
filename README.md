# Token Radar (radar-2)

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Yuibnb/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Yuibnb/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entered in [make.fun](https://make.fun/bounty/token-radar-01)'s "Build the best token launch radar" bounty ($1,325 in USDC).

A bounty entry: a static dashboard that ranks pre-token DeFi protocols by
model-implied token value and shows a farm plan for each one. Node 22,
standard library only, no build step, no network calls from the page.

## Run

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json | directory with snapshot.json>
```

`main.ts` reads the sealed snapshot, scores every rankable pre-token
protocol, and writes to the output directory: `board.json` (the ranked
board), `data.js` (the same radar as `window.RADAR`, for the dashboard),
`dashboard/` (the page), `screenshots/` (copied through) and
`dossier.json` (built with the vendored `vendor/makefun-board.ts`).

The run refuses to finish unless `screenshots/` holds at least 3 PNG/JPEG
images (the board, a detail view and a filtered view), and `boardIssue`
re-checks the board before anything is written: every watchlist slug
present, ranks 1..n with implied value monotonically non-increasing, and
3..12 farm steps of 20..600 characters per row.

## The model

One function scores every row; no protocol name is special-cased:

```
implied = exp(6.965) * tvl_usd^0.522
          * (1 + clamp(change_7d, -60, 120) / 100 * 0.25)     growth
          * (0.6 + min(age_days, 1095) / 1095 * 0.4)           maturity
          * token_odds                                          expected value
```

with the implied/TVL ratio capped at 0.02..0.60, and unknown age taken as
365 days. `token_odds` is the Laplace-smoothed share of same-age protocols
in the snapshot that record a token (age buckets 365/730/1095 days), so
implied value is an expected value, not a raw market-cap guess. Every row
also carries its P25..P75 range from the leave-one-out residuals, a
net-of-fees farm figure (implied minus gas, per hour of farm work), and a
rank range over 200 seeded bootstrap refits of the regression. Validation
on the snapshot's own 128 live-token protocols (each predicted from all
the others):

| model | median |log error| |
| --- | --- |
| flat TVL x 0.25 (starter) | 1.59 |
| radar-2 log-log regression | 1.22 |

Market cap grows sub-linearly with TVL in this snapshot, so the log-log
line beats any flat multiple; growth and age are kept as small stated
adjustments because the bounty asks for them.

## The early radar is cleaned

Below the $50M floor a protocol only ranks if it records no token
(`mcap`, `gecko_id`, `symbol` all null) and is not a bridge, liquid
staking/restaking, restaked BTC or exchange product, not a versioned
pool, and not a wrapped/staked asset. The starter's early board let
WBTC, Binance staked ETH and big exchanges in; this one does not.

## Layout

- `main.ts` — entry point, output writer, gate checks
- `lib/model.ts` — radar-2 model, board builder, validation, farm steps
- `dashboard/` — the page (`index.html`, `app.css`, `app.js`), reads `../data.js`
- `vendor/makefun-board.ts` — the bounty's dossier library, unmodified
- `out1/`, `out2/` — two runs of the same snapshot, byte-identical outputs
- `.makefun/freshness.json` — the platform's freshness proof

Open `out1/dashboard/index.html` (with `out1/data.js` beside it) in a
browser to view the dashboard; it makes no network requests.

---

<sub>Entered on [make.fun](https://make.fun/?ref=fanya7373&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
