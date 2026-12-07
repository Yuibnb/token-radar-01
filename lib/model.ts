// Token Radar model v2 (radar-2): implied value from a log-log regression
// fitted on the snapshot's own live-token protocols.
//
// What the data actually says (leave-one-out, 128 live-token protocols
// with mcap > 0, computed from this snapshot before any board was built):
//   flat TVL x 0.25 (starter)            median |log error| 1.59
//   global median mcap/TVL               median |log error| 1.62
//   category median mcap/TVL             median |log error| 1.71
//   log-log regression log(mcap) on log(TVL)  median |log error| 1.22
// So a linear TVL multiple is the wrong shape: market cap grows
// sub-linearly with TVL. The fitted line is
//   log(mcap) = 6.965 + 0.522 * log(tvl_usd)
//   implied   = exp(6.965) * tvl_usd^0.522  (about 1058 * tvl^0.522)
// Growth and age do not improve the leave-one-out error (1.22 -> 1.24),
// but the bounty asks for them, so they stay as small, stated
// adjustments: growth weight 0.25 (clamped -60..120%), maturity
// 0.6..1.0 over 1095 days, unknown age = 365 days.
// The implied ratio is capped at 0.02..0.60 of TVL so a tiny protocol
// is never priced above 60% of its TVL and a giant one never below 2%.
// Implied value is an expected value: the figure above times the token
// odds, the share of same-age peers in this snapshot that do record a
// token (Laplace-smoothed per age bucket, bucket edges 365/730/1095
// days, unknown age falls back to the overall rate). Each row also
// carries the P25..P75 range of the leave-one-out residuals and a
// net-of-fees farm figure (implied minus gas, divided by the hours the
// farm plan takes). No protocol name is ever special-cased: one
// function scores every row.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  log_intercept: number;
  log_slope: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  ratio_min: number;
  ratio_max: number;
  odds_alpha: number;
  odds_bucket_edges: number[];
}

export const MODEL: ModelConstants = {
  log_intercept: 6.965,
  log_slope: 0.522,
  growth_weight: 0.25,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  ratio_min: 0.02,
  ratio_max: 0.6,
  odds_alpha: 2,
  odds_bucket_edges: [365, 730, 1095],
};

export const MODEL_VERSION = 'radar-2';
export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;

export interface FarmStep { text: string; cost: string; time: string; }

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  token_odds: number;
  implied_low_usd: number;
  implied_high_usd: number;
  rank_low: number;
  rank_high: number;
  farm_cost_usd: number;
  farm_hours: number;
  net_usd: number;
  net_per_hour: number;
  model: {
    log_intercept: number;
    log_slope: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    implied_ratio: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  token_odds: number;
  implied_low_usd: number;
  implied_high_usd: number;
  rank_low: number;
  rank_high: number;
  net_usd: number;
  net_per_hour: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface Validation {
  live_count: number;
  regression_median_log_error: number;
  regression_mean_log_error: number;
  flat_median_log_error: number;
  flat_mean_log_error: number;
  range_low_mult: number;
  range_high_mult: number;
  range_coverage: number;
  odds_brier: number;
  odds_brier_baseline: number;
  log_slope: number;
  log_intercept: number;
}

export interface OddsTable {
  alpha: number;
  bucket_edges: number[];
  rates: number[];
  overall: number;
}

export interface Accounting {
  total: number;
  ranked: number;
  live: number;
  set_aside: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  watchlist_slugs: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  odds: OddsTable;
  accounting: Accounting;
  bootstrap_refits: number;
  validation: Validation;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function bucketOf(age: number | null, edges: number[]): number {
  if (age === null) return edges.length;
  let b = 0;
  while (b < edges.length && age >= edges[b]!) b++;
  return b;
}

// Token odds: the Laplace-smoothed share of protocols in each no-token
// age bucket that do record a token in this snapshot. Unknown age uses
// the overall rate. Computed once per snapshot, never per protocol name.
export function oddsTable(snapshot: Snapshot, model: ModelConstants): OddsTable {
  const n = model.odds_bucket_edges.length + 1;
  const counts = new Array<number>(n).fill(0);
  const tokens = new Array<number>(n).fill(0);
  let total = 0;
  let totalTokens = 0;
  for (const p of snapshot.protocols) {
    const b = bucketOf(ageDays(snapshot.as_of, p.listed_at), model.odds_bucket_edges);
    counts[b]!++;
    total++;
    if (!isPreToken(p)) { tokens[b]!++; totalTokens++; }
  }
  const a = model.odds_alpha;
  const rates = counts.map((c, i) => (tokens[i]! + a) / (c + 2 * a));
  return { alpha: a, bucket_edges: model.odds_bucket_edges, rates, overall: (totalTokens + a) / (total + 2 * a) };
}

export function oddsFor(p: SnapshotProtocol, asOf: string, odds: OddsTable): number {
  return odds.rates[bucketOf(ageDays(asOf, p.listed_at), odds.bucket_edges)]!;
}

function rawImplied(tvl: number, growthPct: number, ageForModel: number, odds: number, intercept: number, slope: number, model: ModelConstants): number {
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  let implied = Math.exp(intercept + slope * Math.log(Math.max(1, tvl))) * growthMult * maturityMult * odds;
  const ratio = implied / Math.max(1, tvl);
  if (ratio > model.ratio_max) implied = tvl * model.ratio_max;
  if (ratio < model.ratio_min) implied = tvl * model.ratio_min;
  return implied;
}

export function impliedValue(p: SnapshotProtocol, asOf: string, model: ModelConstants, odds: number): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; ratio: number; tokenOdds: number } {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const implied = rawImplied(p.tvl_usd, growthPct, ageForModel, odds, model.log_intercept, model.log_slope, model);
  const ratio = implied / Math.max(1, p.tvl_usd);
  return { implied: Math.max(1, Math.round(implied)), growthPct, growthMult, maturityMult, age, ratio: round4(ratio), tokenOdds: round4(odds) };
}

export function farmEconomics(implied: number, capital: number, hold: number): { cost_usd: number; hours: number; net_usd: number; net_per_hour: number } {
  const weeks = Math.max(1, Math.round(hold / 7));
  const cost = (capital >= 150 ? 8 : 4) + 2 * weeks;
  const hours = 0.25 + weeks * (10 / 60) + 0.25 + 5 / 60;
  const net = implied - cost;
  return { cost_usd: Math.round(cost), hours: round4(hours), net_usd: Math.max(1, Math.round(net)), net_per_hour: round4(net / hours) };
}

const BOOTSTRAP_REFITS = 200;

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Rank stability: refit the regression on 200 seeded bootstrap resamples
// of the live set and record each board row's best and worst rank.
export function bootstrapRanks(snapshot: Snapshot, model: ModelConstants, board: BoardRow[]): Map<string, [number, number]> {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const out = new Map<string, [number, number]>();
  for (const r of board) out.set(r.slug, [r.rank, r.rank]);
  if (live.length < 2) return out;
  const rng = mulberry32(0xc0ffee);
  for (let it = 0; it < BOOTSTRAP_REFITS; it++) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < live.length; i++) {
      const p = live[Math.floor(rng() * live.length)]!;
      xs.push(Math.log(p.tvl_usd));
      ys.push(Math.log(p.mcap_usd as number));
    }
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) ** 2; }
    const slope = den === 0 ? model.log_slope : num / den;
    const inter = my - slope * mx;
    const scored = board.map((r) => ({
      slug: r.slug,
      implied: rawImplied(r.tvl_usd, Math.min(model.growth_cap, Math.max(model.growth_floor, r.change_7d ?? 0)), r.age_days ?? model.unknown_age_days, r.token_odds, inter, slope, model),
    }));
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    scored.forEach((s, i) => {
      const cur = out.get(s.slug)!;
      out.set(s.slug, [Math.min(cur[0], i + 1), Math.max(cur[1], i + 1)]);
    });
  }
  return out;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// Rankable = pre-token AND not a wrapped / staked / bridged product of a
// token that already trades, not an exchange, not a versioned pool.
// The starter's early radar only excluded CEX and versioned names, so it
// let WBTC, Binance staked ETH, Bybit and other CEX/bridge giants into a
// "pre-token" board. This rule is the same rule the watchlist uses.
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  const words = p.name.toLowerCase().split(/[^a-z]+/);
  if (words.includes('wrapped') || words.includes('staked') || words.includes('staking')) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

// Leave-one-out validation on the live-token protocols in the snapshot.
// Fits log(mcap) on log(TVL) on all live protocols except the one being
// predicted, then compares. Also scores the starter's flat 0.25 multiple
// the same way, so the dashboard can show the improvement honestly.
export function validateModel(snapshot: Snapshot, model: ModelConstants): Validation {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const regErrs: number[] = [];
  const flatErrs: number[] = [];
  const residuals: number[] = [];
  for (const p of live) {
    const peers = live.filter((q) => q !== p);
    const xs = peers.map((q) => Math.log(q.tvl_usd));
    const ys = peers.map((q) => Math.log(q.mcap_usd as number));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0; let den = 0;
    for (let i = 0; i < xs.length; i++) { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) * (xs[i]! - mx); }
    const slope = den === 0 ? model.log_slope : num / den;
    const inter = my - slope * mx;
    const pred = Math.exp(inter + slope * Math.log(p.tvl_usd));
    const res = Math.log(pred / (p.mcap_usd as number));
    residuals.push(res);
    regErrs.push(Math.abs(res));
    flatErrs.push(Math.abs(Math.log((p.tvl_usd * 0.25) / (p.mcap_usd as number))));
  }
  const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2; };
  const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const quantile = (a: number[], q: number): number => {
    const s = [...a].sort((x, y) => x - y);
    if (s.length === 0) return 1;
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
  };
  const rangeLow = Math.exp(quantile(residuals, 0.25));
  const rangeHigh = Math.exp(quantile(residuals, 0.75));
  let covered = 0;
  for (const r of residuals) {
    const actualOverPred = Math.exp(-r);
    if (actualOverPred >= rangeLow && actualOverPred <= rangeHigh) covered++;
  }
  // Leave-one-out Brier score of the age-bucket token odds against each
  // protocol's actual token record, versus the global base rate.
  const edges = model.odds_bucket_edges;
  const nB = edges.length + 1;
  const counts = new Array<number>(nB).fill(0);
  const tokens = new Array<number>(nB).fill(0);
  let total = 0;
  let totalTokens = 0;
  const rows: { y: number; b: number }[] = [];
  for (const p of snapshot.protocols) {
    const y = isPreToken(p) ? 0 : 1;
    const b = bucketOf(ageDays(snapshot.as_of, p.listed_at), edges);
    counts[b]!++;
    tokens[b]! += y;
    total++;
    totalTokens += y;
    rows.push({ y, b });
  }
  const a = model.odds_alpha;
  let brier = 0;
  let brierBase = 0;
  for (const r of rows) {
    const pred = (tokens[r.b]! - r.y + a) / (counts[r.b]! - 1 + 2 * a);
    const base = (totalTokens - r.y + a) / (total - 1 + 2 * a);
    brier += (pred - r.y) ** 2;
    brierBase += (base - r.y) ** 2;
  }
  return {
    live_count: live.length,
    regression_median_log_error: round4(median(regErrs)),
    regression_mean_log_error: round4(mean(regErrs)),
    flat_median_log_error: round4(median(flatErrs)),
    flat_mean_log_error: round4(mean(flatErrs)),
    range_low_mult: round4(rangeLow),
    range_high_mult: round4(rangeHigh),
    range_coverage: round4(covered / Math.max(1, live.length)),
    odds_brier: round4(brier / Math.max(1, rows.length)),
    odds_brier_baseline: round4(brierBase / Math.max(1, rows.length)),
    log_slope: model.log_slope,
    log_intercept: model.log_intercept,
  };
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, odds: OddsTable = oddsTable(snapshot, model), validation: Validation = validateModel(snapshot, model)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, oddsFor(p, snapshot.as_of, odds));
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const econ = farmEconomics(s.implied, capitalFor(s.p, s.tokenOdds), holdDaysFor(s.age));
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: s.implied,
      token_odds: s.tokenOdds,
      implied_low_usd: Math.max(1, Math.round(s.implied * validation.range_low_mult)),
      implied_high_usd: Math.max(1, Math.round(s.implied * validation.range_high_mult)),
      rank_low: i + 1,
      rank_high: i + 1,
      farm_cost_usd: econ.cost_usd,
      farm_hours: econ.hours,
      net_usd: econ.net_usd,
      net_per_hour: econ.net_per_hour,
      model: {
        log_intercept: model.log_intercept,
        log_slope: model.log_slope,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
        implied_ratio: s.ratio,
      },
      farm_steps: farmSteps(s.p, s.age, s.tokenOdds).map(stepText),
    };
  });
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

// Typical first-transaction gas on the protocol's main chain, from the chain
// name in the snapshot: L2s and Solana are cents, Ethereum mainnet is dollars.
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 'under $0.05';
  if (c.includes('polygon') || c.includes('matic')) return '$0.02-0.10';
  if (c.includes('bsc') || c.includes('bnb')) return '$0.20-0.60';
  if (c.includes('arbitrum') || c.includes('base') || c.includes('optimism') || c.includes('zksync') || c.includes('linea') || c.includes('scroll')) return '$0.40-1.20';
  if (c.includes('avalanche')) return '$0.80-2.00';
  if (c.includes('ethereum') || c === 'eth') return '$6-12';
  return '$1-5';
}

// Position size from the snapshot's own numbers: bigger TVL means a deeper,
// safer farm, and a higher token-odds estimate justifies a larger ticket.
// Rounded to a clean number so the plan reads like a real order.
function capitalFor(p: SnapshotProtocol, odds: number): number {
  let base: number;
  if (p.tvl_usd >= 5_000_000_000) base = 250;
  else if (p.tvl_usd >= 1_000_000_000) base = 150;
  else if (p.tvl_usd >= 100_000_000) base = 100;
  else base = 50;
  const scaled = Math.round((base * (0.5 + odds)) / 10) * 10;
  return Math.max(25, Math.min(500, scaled));
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

// The main qualifying action, named with the concrete instrument the category
// implies (supply market, LP pool, vault, margin account...) on the
// protocol's own main chain.
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC in ${name}'s USDC supply market on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s USDC-stablecoin pool on ${chain} and keep the LP position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and make one deposit in its app so the bridge is used.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small position with 2x max leverage.`;
  if (c.includes('prediction')) return `Fund $${capital} of USDC on ${name} and place one position in a market with over $100k of volume.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into ${name}'s highest-TVL vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable')) return `Mint $${capital} of the stable asset through ${name} on ${chain} against $${capital * 2} of collateral.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it in the wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  return `Deposit $${capital} of USDC into ${name}'s main market on ${chain} and keep the position open.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null, odds: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p, odds);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  // A monitoring trigger derived from the snapshot's own 7d change: review the
  // position if the weekly trend drops 5 points below its current level.
  const trend = p.change_7d === null ? null : Math.floor((p.change_7d - 5) * 10) / 10;
  return [
    { text: `Use a fresh wallet that holds only the farm budget, and keep its seed phrase offline; never reuse an address that already holds other assets.`, cost: `under ${gas} for the first transaction on ${chain}`, time: '5 minutes' },
    { text: `Open ${p.name} only through its official link, connect the wallet, and approve the one contract the app asks for.`, cost: `about ${gas} of gas for the approval`, time: '5 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital plus about ${gas} of gas`, time: '15 minutes to set up' },
    { text: `Add a second qualifying position of $${Math.max(25, Math.round(capital / 2))} in a different market or vault of ${p.name} so one bad pool cannot wipe the whole farm.`, cost: `$${Math.max(25, Math.round(capital / 2))} of capital plus about ${gas} of gas`, time: '10 minutes' },
    { text: `Make one small qualifying action each week (deposit, borrow, swap or vote) so the wallet stays active across snapshots.`, cost: `about ${gas} of gas a week`, time: '10 minutes a week' },
    ...(trend === null
      ? [{ text: `Check ${p.name}'s TVL and the 7-day change on the analytics page every week; if the trend turns sharply negative, shrink the position before the next snapshot.`, cost: 'no cost, just monitoring', time: '10 minutes a week' }]
      : [{ text: `Check ${p.name}'s 7-day TVL change every week (currently ${p.change_7d}%); if it drops below ${trend}%, cut the position in half before the next snapshot.`, cost: 'no cost, just monitoring', time: '10 minutes a week' }]),
    { text: `Hold both positions for at least ${hold} days so the activity is counted in more than one snapshot window.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `When a token or points program is announced, open the protocol's own rewards page from its published link and claim only there; never pay a fee to claim.`, cost: 'no fee to check or claim', time: '10 minutes at claim time' },
    { text: `Write the wallet address, dates, amounts and every transaction hash in a farm log, so you can repeat the farm or unwind it in one sitting.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains,
    tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at,
    age_days: row.age_days, implied_value_usd: row.implied_value_usd, token_odds: row.token_odds,
    implied_low_usd: row.implied_low_usd, implied_high_usd: row.implied_high_usd,
    rank_low: row.rank_low, rank_high: row.rank_high, net_usd: row.net_usd, net_per_hour: row.net_per_hour,
    growth_multiplier: row.model.growth_multiplier, maturity_multiplier: row.model.maturity_multiplier,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const odds = oddsTable(snapshot, model);
  const validation = validateModel(snapshot, model);
  const board = buildBoard(snapshot, model, odds, validation);
  const index = bySlug(snapshot.protocols);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const ranges = bootstrapRanks(snapshot, model, board);
  for (const r of board) {
    const range = ranges.get(r.slug) ?? [r.rank, r.rank];
    r.rank_low = range[0];
    r.rank_high = range[1];
  }
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model, model_version: MODEL_VERSION, watchlist_size: snapshot.watchlist.length,
    watchlist_slugs: snapshot.watchlist.filter((s) => index.has(s)),
    board_size: board.length, early_size: early, live_size: live.length,
    odds, bootstrap_refits: BOOTSTRAP_REFITS,
    accounting: { total: snapshot.protocols.length, ranked: board.length, live: liveCount, set_aside: snapshot.protocols.length - board.length - liveCount },
    validation,
    rows: board.map(radarRow), live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug, name: p.name, category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
