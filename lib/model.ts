// Real models, small enough to train in a browser tab.
import { N_PUBLIC, N_TRAIN, rng, type Row } from "./data.ts";
import { applyOp, describe, isFeature, NUMERIC, TEXT, type Column, type Idea, type Numeric, type Op } from "./ops.ts";

export type ModelName = "linear" | "trees" | "forest" | "net";

export type Config = {
  /** How much each kind of model counts in the final prediction. */
  mix: Partial<Record<ModelName, number>>;
  encoding: "none" | "target" | "onehot" | "frequency";
  trees: number;
  depth: number;
  rate: number;
  subsample: number;
  minChild: number;
  l2: number;
  seeds: number;
  earlyStop: boolean;
  balance: boolean;
  pseudo: boolean;
  noisy: number;
  drop: Column[];
  keep: { column: Numeric; min: number; max: number }[];
  ops: Op[];
};

export const START: Config = {
  mix: {},
  encoding: "none",
  trees: 100,
  depth: 3,
  rate: 0.1,
  subsample: 0.8,
  minChild: 8,
  l2: 2,
  seeds: 1,
  earlyStop: false,
  balance: false,
  pseudo: false,
  noisy: 0,
  drop: [],
  keep: [],
  ops: [],
};

/** Two configurations with the same key train to exactly the same score. */
export const configKey = (c: Config) =>
  JSON.stringify({ ...c, mix: Object.entries(c.mix).sort(([a], [b]) => a.localeCompare(b)), drop: [...c.drop].sort() });

/** Build the next configuration from an idea. */
export function applyIdea(cfg: Config, idea: Idea): Config {
  if (isFeature(idea)) return { ...cfg, ops: [...cfg.ops, idea] };
  switch (idea.op) {
    case "set_params":
      return {
        ...cfg,
        rate: idea.learning_rate ?? cfg.rate,
        trees: idea.trees ?? cfg.trees,
        depth: idea.depth ?? cfg.depth,
        subsample: idea.subsample ?? cfg.subsample,
        minChild: idea.min_child ?? cfg.minChild,
        l2: idea.l2 ?? cfg.l2,
      };
    case "early_stopping":
      return { ...cfg, earlyStop: true };
    case "average_seeds":
      return { ...cfg, seeds: idea.copies };
    case "blend": {
      const others = Object.entries(cfg.mix).filter(([k]) => k !== idea.with);
      const sum = others.reduce((s, [, w]) => s + w!, 0) || 1;
      return {
        ...cfg,
        mix: {
          ...Object.fromEntries(others.map(([k, w]) => [k, (w! / sum) * (1 - idea.weight)])),
          [idea.with]: idea.weight,
        },
      };
    }
    case "switch_model":
      return { ...cfg, mix: { [idea.to]: 1 } };
    case "encode_text":
      return { ...cfg, encoding: idea.method };
    case "drop_columns":
      return { ...cfg, drop: [...new Set([...cfg.drop, ...idea.columns])] };
    case "keep_rows":
      return { ...cfg, keep: [...cfg.keep, { column: idea.column, min: idea.min, max: idea.max }] };
    case "drop_noisy":
      return { ...cfg, noisy: idea.percent };
    case "class_weight":
      return { ...cfg, balance: true };
    case "pseudo_label":
      return { ...cfg, pseudo: true };
  }
}

type Vec = Float64Array<ArrayBuffer>;
type Feature = { name: string; col: Vec };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Area under the ROC curve, ties shared. */
export function auc(pred: ArrayLike<number>, y: ArrayLike<number>): number {
  const ix = Array.from({ length: pred.length }, (_, i) => i).sort((a, b) => pred[a] - pred[b]);
  let rankSum = 0;
  let pos = 0;
  for (let i = 0; i < ix.length; ) {
    let j = i;
    while (j < ix.length && pred[ix[j]] === pred[ix[i]]) j++;
    const rank = (i + j + 1) / 2;
    for (let k = i; k < j; k++)
      if (y[ix[k]]) {
        rankSum += rank;
        pos++;
      }
    i = j;
  }
  const neg = ix.length - pos;
  return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;
}

/** Average lateness per category, learned only from `fit` rows, out-of-fold for those rows. */
function targetEncode(rows: Row[], column: (typeof TEXT)[number], fit: number[], y: Vec): Vec {
  const FOLDS = 5;
  const smooth = 12;
  type Sums = Map<string, [number, number]>;
  const all: Sums = new Map();
  const byFold: Sums[] = Array.from({ length: FOLDS }, () => new Map());
  let sum = 0;
  const bump = (m: Sums, k: string, v: number) => {
    const e = m.get(k) ?? [0, 0];
    e[0] += v;
    e[1]++;
    m.set(k, e);
  };
  fit.forEach((i, n) => {
    bump(all, rows[i][column], y[i]);
    bump(byFold[n % FOLDS], rows[i][column], y[i]);
    sum += y[i];
  });
  const prior = sum / fit.length;
  const out = Float64Array.from(rows, (r) => {
    const [s, c] = all.get(r[column]) ?? [0, 0];
    return (s + prior * smooth) / (c + smooth);
  });
  fit.forEach((i, n) => {
    const [s, c] = all.get(rows[i][column])!;
    const [fs, fc] = byFold[n % FOLDS].get(rows[i][column])!;
    out[i] = (s - fs + prior * smooth) / (c - fc + smooth);
  });
  return out;
}

function features(rows: Row[], cfg: Config, fit: number[], y: Vec): Feature[] {
  const out: Feature[] = [];
  for (const c of NUMERIC)
    if (!cfg.drop.includes(c)) out.push({ name: c, col: Float64Array.from(rows, (r) => r[c]) });
  for (const c of TEXT) {
    if (cfg.encoding === "none" || cfg.drop.includes(c)) continue;
    if (cfg.encoding === "target") out.push({ name: c, col: targetEncode(rows, c, fit, y) });
    else if (cfg.encoding === "frequency") {
      const m = new Map<string, number>();
      for (const r of rows) m.set(r[c], (m.get(r[c]) ?? 0) + 1);
      out.push({ name: c, col: Float64Array.from(rows, (r) => m.get(r[c])!) });
    } else
      for (const v of [...new Set(rows.map((r) => r[c]))].sort())
        out.push({ name: c, col: Float64Array.from(rows, (r) => (r[c] === v ? 1 : 0)) });
  }
  for (const op of cfg.ops) for (const col of applyOp(op, rows)) out.push({ name: describe(op), col });
  // With everything dropped there is still something to fit.
  return out.length ? out : [{ name: "nothing", col: new Float64Array(rows.length) }];
}

function standardise(cols: Vec[], fit: number[]): Vec[] {
  return cols.map((c) => {
    let m = 0;
    let v = 0;
    for (const i of fit) m += c[i];
    m /= fit.length;
    for (const i of fit) v += (c[i] - m) ** 2;
    const s = Math.sqrt(v / fit.length) || 1;
    return c.map((x) => Math.max(-6, Math.min(6, (x - m) / s)));
  });
}

type Watch = (step: number, z: Vec) => void;

function fitLinear(X: Vec[], y: Vec, w8: Vec, fit: number[]): Vec {
  const w = new Float64Array(X.length);
  let b = 0;
  const z = new Float64Array(y.length);
  for (let step = 0; step < 150; step++) {
    const g = new Float64Array(X.length);
    let gb = 0;
    for (const i of fit) {
      const e = (sigmoid(z[i]) - y[i]) * w8[i];
      gb += e;
      for (let f = 0; f < X.length; f++) g[f] += e * X[f][i];
    }
    b -= (0.8 * gb) / fit.length;
    for (let f = 0; f < X.length; f++) w[f] -= (0.8 * g[f]) / fit.length;
    for (let i = 0; i < z.length; i++) {
      let s = b;
      for (let f = 0; f < X.length; f++) s += w[f] * X[f][i];
      z[i] = s;
    }
  }
  return z.map(sigmoid);
}

/** One hidden layer, ReLU, Adam. */
function fitNet(X: Vec[], y: Vec, w8: Vec, fit: number[], seed: number, epochs: number, onEpoch: () => void): Vec {
  const H = 24;
  const D = X.length;
  const n = y.length;
  const r = rng(seed * 4241 + 3);
  const flat = new Float64Array(n * D);
  for (let f = 0; f < D; f++) for (let i = 0; i < n; i++) flat[i * D + f] = X[f][i];
  const size = H * D + H + H + 1;
  const p = Float64Array.from({ length: size }, (_, i) =>
    i < H * D ? (r() - 0.5) * 2 * Math.sqrt(3 / D) : i < H * D + H ? 0 : i < size - 1 ? (r() - 0.5) * 0.6 : 0,
  );
  const m = new Float64Array(size);
  const v = new Float64Array(size);
  const g = new Float64Array(size);
  const h = new Float64Array(H);
  const B = H * D;
  const O = B + H;
  const forward = (i: number) => {
    let z = p[size - 1];
    for (let k = 0; k < H; k++) {
      let s = p[B + k];
      for (let f = 0; f < D; f++) s += p[k * D + f] * flat[i * D + f];
      h[k] = s > 0 ? s : 0;
      z += p[O + k] * h[k];
    }
    return z;
  };
  const order = [...fit];
  let t = 0;
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rate = 0.008 * (1 - (0.9 * e) / epochs);
    for (let s = 0; s < order.length; s += 64) {
      g.fill(0);
      const batch = order.slice(s, s + 64);
      for (const i of batch) {
        const d = ((sigmoid(forward(i)) - y[i]) * w8[i]) / batch.length;
        g[size - 1] += d;
        for (let k = 0; k < H; k++) {
          if (h[k] === 0) continue;
          g[O + k] += d * h[k];
          const dk = d * p[O + k];
          g[B + k] += dk;
          for (let f = 0; f < D; f++) g[k * D + f] += dk * flat[i * D + f];
        }
      }
      t++;
      const c1 = 1 - 0.9 ** t;
      const c2 = 1 - 0.999 ** t;
      for (let q = 0; q < size; q++) {
        const gq = g[q] + (q < B ? 2e-3 * p[q] : 0);
        m[q] = 0.9 * m[q] + 0.1 * gq;
        v[q] = 0.999 * v[q] + 0.001 * gq * gq;
        p[q] -= (rate * m[q]) / c1 / (Math.sqrt(v[q] / c2) + 1e-8);
      }
    }
    onEpoch();
  }
  return Float64Array.from({ length: n }, (_, i) => sigmoid(forward(i)));
}

const BINS = 40;

function binColumns(cols: Vec[], fit: number[]) {
  return cols.map((c) => {
    const sorted = Float64Array.from(fit, (i) => c[i]).sort();
    const cuts: number[] = [];
    for (let b = 1; b < BINS; b++) {
      const v = sorted[Math.floor((b * sorted.length) / BINS)];
      if (v !== cuts[cuts.length - 1] && v > sorted[0]) cuts.push(v);
    }
    // A rare flag can fall between quantiles. Split at its top value instead of losing it.
    if (!cuts.length && sorted[sorted.length - 1] > sorted[0]) cuts.push(sorted[sorted.length - 1]);
    return Uint8Array.from(c, (v) => {
      let lo = 0;
      let hi = cuts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cuts[mid] <= v) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    });
  });
}

type TreeSettings = {
  trees: number;
  depth: number;
  rate: number;
  subsample: number;
  columns: number;
  minChild: number;
  l2: number;
  /** Trees that ignore each other and vote, rather than correcting each other. */
  forest: boolean;
  earlyStop: boolean;
};

/** Histogram trees, boosted or voting. */
function fitTrees(
  X: Uint8Array[],
  y: Vec,
  w8: Vec,
  fitAll: number[],
  s: TreeSettings,
  seed: number,
  gains: Float64Array,
  onTree: Watch,
): Vec {
  const n = y.length;
  const r = rng(seed * 7919 + 17);
  const held = s.earlyStop ? fitAll.filter((_, k) => k % 7 === 3) : [];
  const fit = s.earlyStop ? fitAll.filter((_, k) => k % 7 !== 3) : fitAll;
  let pos = 0;
  let all = 0;
  for (const i of fit) {
    pos += y[i] * w8[i];
    all += w8[i];
  }
  const base = Math.log((pos + 1) / (all - pos + 1));
  const z = new Float64Array(n).fill(base);
  const votes = new Float64Array(n);
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const node = new Int32Array(n);
  let bestLoss = Infinity;
  let bestAt = 0;
  let bestZ: Vec | null = null;

  for (let t = 0; t < s.trees; t++) {
    if (!s.forest || t === 0)
      for (const i of fit) {
        const p = sigmoid(z[i]);
        g[i] = (y[i] - p) * w8[i];
        h[i] = p * (1 - p) * w8[i];
      }
    const sample = fit.filter(() => r() < s.subsample);
    const use = X.map((_, f) => f).filter(() => r() < s.columns);
    node.fill(0);
    let first = 0;
    let width = 1;
    for (let d = 0; d < s.depth; d++) {
      const best = Array.from({ length: width }, () => ({ gain: 1e-6, f: -1, b: 0 }));
      for (const f of use) {
        const G = new Float64Array(width * BINS);
        const Hs = new Float64Array(width * BINS);
        const C = new Int32Array(width * BINS);
        const col = X[f];
        for (const i of sample) {
          const k = (node[i] - first) * BINS + col[i];
          G[k] += g[i];
          Hs[k] += h[i];
          C[k]++;
        }
        for (let q = 0; q < width; q++) {
          let Gt = 0;
          let Ht = 0;
          let Ct = 0;
          for (let b = 0; b < BINS; b++) {
            Gt += G[q * BINS + b];
            Ht += Hs[q * BINS + b];
            Ct += C[q * BINS + b];
          }
          if (Ct < 2 * s.minChild) continue;
          const parent = (Gt * Gt) / (Ht + s.l2 + 1e-9);
          let Gl = 0;
          let Hl = 0;
          let Cl = 0;
          for (let b = 0; b < BINS - 1; b++) {
            Gl += G[q * BINS + b];
            Hl += Hs[q * BINS + b];
            Cl += C[q * BINS + b];
            if (Cl < s.minChild || Ct - Cl < s.minChild) continue;
            const gain =
              (Gl * Gl) / (Hl + s.l2 + 1e-9) + ((Gt - Gl) * (Gt - Gl)) / (Ht - Hl + s.l2 + 1e-9) - parent;
            if (gain > best[q].gain) best[q] = { gain, f, b };
          }
        }
      }
      for (const b of best) if (b.f >= 0) gains[b.f] += b.gain;
      const nextFirst = first + width;
      for (let i = 0; i < n; i++) {
        const q = node[i] - first;
        const b = best[q];
        node[i] = nextFirst + q * 2 + (b.f >= 0 && X[b.f][i] > b.b ? 1 : 0);
      }
      first = nextFirst;
      width *= 2;
    }
    const G = new Float64Array(width);
    const Hs = new Float64Array(width);
    for (const i of sample) {
      G[node[i] - first] += g[i];
      Hs[node[i] - first] += h[i];
    }
    for (let i = 0; i < n; i++) {
      const q = node[i] - first;
      const step = G[q] / (Hs[q] + s.l2 + 1e-9);
      if (s.forest) votes[i] += step;
      else z[i] += s.rate * step;
    }
    onTree(t + 1, z);
    if (s.earlyStop) {
      let loss = 0;
      for (const i of held) loss -= Math.log(Math.max(1e-9, y[i] ? sigmoid(z[i]) : 1 - sigmoid(z[i])));
      if (loss < bestLoss) {
        bestLoss = loss;
        bestAt = t;
        bestZ = z.slice();
      } else if (t - bestAt >= 20) break;
    }
  }
  if (s.forest) return z.map((b, i) => sigmoid(b + votes[i] / s.trees));
  return (bestZ ?? z).map(sigmoid);
}

type Options = {
  seeds: number;
  onStep?: (done: number) => void;
  /** Called with raw tree scores while the first copy trains, for learning curves. */
  watch?: Watch;
};

function predictOnce(rows: Row[], cfg: Config, fit: number[], y: Vec, o: Options) {
  const n = rows.length;
  const feats = features(rows, cfg, fit, y);
  const cols = feats.map((f) => f.col);
  const gains = new Float64Array(cols.length);
  const w8 = new Float64Array(n).fill(1);
  if (cfg.balance) {
    const pos = fit.reduce((s, i) => s + y[i], 0);
    for (const i of fit) w8[i] = fit.length / (2 * (y[i] ? pos : fit.length - pos));
  }
  const mix = Object.entries(cfg.mix) as [ModelName, number][];
  const has = (m: ModelName) => mix.some(([k]) => k === m);
  const FOREST = 120;
  const EPOCHS = 24;
  const total =
    (has("trees") ? cfg.trees * o.seeds : 0) + (has("forest") ? FOREST : 0) + (has("net") ? EPOCHS * 4 : 0) + 1;
  let done = 0;
  const tick = (by = 1) => {
    done += by;
    o.onStep?.(Math.min(1, done / total));
  };
  const binned = has("trees") || has("forest") ? binColumns(cols, fit) : [];
  const flat = has("linear") || has("net") ? standardise(cols, fit) : [];
  const sum = new Float64Array(n);
  const add = (p: Vec, w: number) => {
    for (let i = 0; i < n; i++) sum[i] += p[i] * w;
  };
  for (const [name, weight] of mix) {
    if (name === "linear") add(fitLinear(flat, y, w8, fit), weight);
    if (name === "net") add(fitNet(flat, y, w8, fit, 1, EPOCHS, () => tick(4)), weight);
    if (name === "forest")
      add(
        fitTrees(
          binned, y, w8, fit,
          { trees: FOREST, depth: 8, rate: 1, subsample: 0.65, columns: 0.6, minChild: 4, l2: 1, forest: true, earlyStop: false },
          1, gains, () => tick(),
        ),
        weight,
      );
    if (name === "trees")
      for (let s = 1; s <= o.seeds; s++)
        add(
          fitTrees(
            binned, y, w8, fit,
            { ...cfg, columns: 0.8, forest: false },
            s, gains,
            (step, z) => {
              tick();
              if (s === 1) o.watch?.(step, z);
            },
          ),
          weight / o.seeds,
        );
  }
  const by = new Map<string, number>();
  feats.forEach((f, i) => by.set(f.name, (by.get(f.name) ?? 0) + gains[i]));
  return { p: sum, gains: [...by.entries()] };
}

/** Fewer training orders than this and the game refuses the idea instead of running it. */
export const MIN_ROWS = 200;
const keeps = (cfg: Config, r: Row) => cfg.keep.every((k) => r[k.column] >= k.min && r[k.column] <= k.max);
/** How many training orders are left after every row filter. */
export const rowsKept = (rows: Row[], cfg: Config) => rows.slice(0, N_TRAIN).filter((r) => keeps(cfg, r)).length;

function predict(rows: Row[], cfg: Config, fitRows: number[], o: Options) {
  // Test labels are blanked, so nothing below can use them by accident.
  const y = Float64Array.from(rows, (r, i) => (i < N_TRAIN ? r.late : 0));
  if (!Object.keys(cfg.mix).length) return { p: new Float64Array(rows.length).fill(0.5), gains: [] };
  let fit = fitRows.filter((i) => keeps(cfg, rows[i]));
  // The game checks MIN_ROWS first. A fold holds two thirds of that, so this is only a safety net.
  if (fit.length < MIN_ROWS / 2) fit = fitRows;
  if (cfg.noisy) {
    const quick: Config = { ...cfg, mix: { trees: 1 }, trees: 60, depth: 3, rate: 0.1, earlyStop: false };
    const miss = new Map<number, number>();
    for (let k = 0; k < 3; k++) {
      const { p } = predictOnce(rows, quick, fit.filter((_, j) => j % 3 !== k), y, { seeds: 1 });
      fit.forEach((i, j) => j % 3 === k && miss.set(i, Math.abs(y[i] - p[i])));
    }
    const cut = [...miss.values()].sort((a, b) => a - b)[Math.floor(miss.size * (1 - cfg.noisy / 100))];
    fit = fit.filter((i) => miss.get(i)! < cut);
  }
  if (cfg.pseudo) {
    const { p } = predictOnce(rows, cfg, fit, y, { seeds: 1 });
    const sure: number[] = [];
    for (let i = N_TRAIN; i < rows.length; i++)
      if (p[i] > 0.95 || p[i] < 0.05) {
        y[i] = p[i] > 0.5 ? 1 : 0;
        sure.push(i);
      }
    fit = [...fit, ...sure];
  }
  return predictOnce(rows, cfg, fit, y, o);
}

export type Result = {
  publicScore: number;
  privateScore: number;
  /** Share of all split gain, by column. Empty when no trees were used. */
  leans: [string, number][];
  ms: number;
};

const trainIx = Array.from({ length: N_TRAIN }, (_, i) => i);

/** Train on the training rows, score on the two hidden halves of the test set. */
export function run(rows: Row[], cfg: Config, onProgress?: (done: number) => void): Result {
  const t0 = performance.now();
  const { p, gains } = predict(rows, cfg, trainIx, { seeds: cfg.seeds, onStep: onProgress });
  const y = rows.map((r) => r.late);
  const a = N_TRAIN;
  const b = N_TRAIN + N_PUBLIC;
  const all = gains.reduce((s, [, g]) => s + g, 0);
  return {
    publicScore: auc(p.subarray(a, b), y.slice(a, b)),
    privateScore: auc(p.subarray(b), y.slice(b)),
    leans: all ? gains.map(([k, g]) => [k, g / all] as [string, number]).sort((x, z) => z[1] - x[1]) : [],
    ms: performance.now() - t0,
  };
}

export const FOLDS = 3;
export type CurvePoint = { step: number; train: number; valid: number };

/** Train without one fold and predict it: the building block of cross-validation. */
export function fold(rows: Row[], cfg: Config, k: number, onCurve?: (c: CurvePoint) => void): Vec {
  const fit = trainIx.filter((i) => i % FOLDS !== k);
  const out = trainIx.filter((i) => i % FOLDS === k);
  const yFit = fit.map((i) => rows[i].late);
  const yOut = out.map((i) => rows[i].late);
  const every = Math.max(4, Math.round(cfg.trees / 32));
  const { p } = predict(rows, cfg, fit, {
    seeds: cfg.seeds,
    watch: onCurve
      ? (step, z) => {
          if (step % every === 0 || step === 1)
            onCurve({ step, train: auc(fit.map((i) => z[i]), yFit), valid: auc(out.map((i) => z[i]), yOut) });
        }
      : undefined,
  });
  return Float64Array.from(out, (i) => p[i]);
}
