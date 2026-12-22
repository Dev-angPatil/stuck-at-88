// Real models, small enough to train in a browser tab.
import { N_PUBLIC, N_TRAIN, rng, type Row } from "./data.ts";
import { applyOp, NUMERIC, TEXT, type Op } from "./ops.ts";

export type Config = {
  model: "none" | "linear" | "trees";
  encodeText: boolean;
  trees: number;
  depth: number;
  rate: number;
  subsample: number;
  minChild: number;
  seeds: number;
  ops: Op[];
};

export const START: Config = {
  model: "none",
  encodeText: false,
  trees: 60,
  depth: 3,
  rate: 0.1,
  subsample: 0.8,
  minChild: 8,
  seeds: 1,
  ops: [],
};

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
function encodeText(rows: Row[], column: (typeof TEXT)[number], fit: number[]) {
  const FOLDS = 5;
  const smooth = 12;
  const all = new Map<string, [number, number]>();
  const byFold = Array.from({ length: FOLDS }, () => new Map<string, [number, number]>());
  let sum = 0;
  const bump = (m: Map<string, [number, number]>, k: string, y: number) => {
    const e = m.get(k) ?? [0, 0];
    e[0] += y;
    e[1]++;
    m.set(k, e);
  };
  fit.forEach((i, n) => {
    bump(all, rows[i][column], rows[i].late);
    bump(byFold[n % FOLDS], rows[i][column], rows[i].late);
    sum += rows[i].late;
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

function features(rows: Row[], cfg: Config, fit: number[]): Float64Array<ArrayBuffer>[] {
  const cols = NUMERIC.map((c) => Float64Array.from(rows, (r) => r[c]));
  if (cfg.encodeText) for (const c of TEXT) cols.push(encodeText(rows, c, fit));
  for (const op of cfg.ops) cols.push(applyOp(op, rows));
  return cols;
}

function fitLinear(cols: Float64Array[], y: Float64Array, fit: number[]) {
  const X = cols.map((c) => {
    let m = 0;
    let v = 0;
    for (const i of fit) m += c[i];
    m /= fit.length;
    for (const i of fit) v += (c[i] - m) ** 2;
    const s = Math.sqrt(v / fit.length) || 1;
    return c.map((x) => (x - m) / s);
  });
  const w = new Float64Array(X.length);
  let b = 0;
  const z = new Float64Array(y.length);
  for (let step = 0; step < 150; step++) {
    const g = new Float64Array(X.length);
    let gb = 0;
    for (const i of fit) {
      const e = sigmoid(z[i]) - y[i];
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

const BINS = 40;

function binColumns(cols: Float64Array[], fit: number[]) {
  return cols.map((c) => {
    const sorted = Float64Array.from(fit, (i) => c[i]).sort();
    const cuts: number[] = [];
    for (let b = 1; b < BINS; b++) {
      const v = sorted[Math.floor((b * sorted.length) / BINS)];
      if (v !== cuts[cuts.length - 1] && v > sorted[0]) cuts.push(v);
    }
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

/** Gradient-boosted trees with histogram splits. */
function fitTrees(
  cols: Float64Array[],
  y: Float64Array,
  fit: number[],
  cfg: Config,
  seed: number,
  onTree: () => void,
) {
  const n = y.length;
  const X = binColumns(cols, fit);
  const r = rng(seed * 7919 + 17);
  let base = 0;
  for (const i of fit) base += y[i];
  base = Math.log(base / (fit.length - base));
  const z = new Float64Array(n).fill(base);
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const lambda = 2;
  const node = new Int32Array(n);

  for (let t = 0; t < cfg.trees; t++) {
    for (const i of fit) {
      const p = sigmoid(z[i]);
      g[i] = y[i] - p;
      h[i] = p * (1 - p);
    }
    const sample = fit.filter(() => r() < cfg.subsample);
    const use = X.map((_, f) => f).filter(() => r() < 0.8);
    node.fill(0);
    let first = 0; // index of first node on this level
    let width = 1;
    for (let d = 0; d < cfg.depth; d++) {
      const best = Array.from({ length: width }, () => ({ gain: 1e-6, f: -1, b: 0 }));
      for (const f of use) {
        const G = new Float64Array(width * BINS);
        const H = new Float64Array(width * BINS);
        const C = new Int32Array(width * BINS);
        for (const i of sample) {
          const k = (node[i] - first) * BINS + X[f][i];
          G[k] += g[i];
          H[k] += h[i];
          C[k]++;
        }
        for (let q = 0; q < width; q++) {
          let Gt = 0;
          let Ht = 0;
          let Ct = 0;
          for (let b = 0; b < BINS; b++) {
            Gt += G[q * BINS + b];
            Ht += H[q * BINS + b];
            Ct += C[q * BINS + b];
          }
          const parent = (Gt * Gt) / (Ht + lambda);
          let Gl = 0;
          let Hl = 0;
          let Cl = 0;
          for (let b = 0; b < BINS - 1; b++) {
            Gl += G[q * BINS + b];
            Hl += H[q * BINS + b];
            Cl += C[q * BINS + b];
            if (Cl < cfg.minChild || Ct - Cl < cfg.minChild) continue;
            const gain =
              (Gl * Gl) / (Hl + lambda) + ((Gt - Gl) * (Gt - Gl)) / (Ht - Hl + lambda) - parent;
            if (gain > best[q].gain) best[q] = { gain, f, b };
          }
        }
      }
      const nextFirst = first + width;
      for (let i = 0; i < n; i++) {
        const q = node[i] - first;
        const s = best[q];
        node[i] = nextFirst + q * 2 + (s.f >= 0 && X[s.f][i] > s.b ? 1 : 0);
      }
      first = nextFirst;
      width *= 2;
    }
    const G = new Float64Array(width);
    const H = new Float64Array(width);
    for (const i of sample) {
      G[node[i] - first] += g[i];
      H[node[i] - first] += h[i];
    }
    for (let i = 0; i < n; i++) {
      const q = node[i] - first;
      z[i] += (cfg.rate * G[q]) / (H[q] + lambda);
    }
    onTree();
  }
  return z.map(sigmoid);
}

function predict(rows: Row[], cfg: Config, fit: number[], seeds: number, onTree: () => void) {
  const y = Float64Array.from(rows, (r) => r.late);
  if (cfg.model === "none") return new Float64Array(rows.length).fill(0.5);
  const cols = features(rows, cfg, fit);
  if (cfg.model === "linear") return fitLinear(cols, y, fit);
  const sum = new Float64Array(rows.length);
  for (let s = 1; s <= seeds; s++) {
    const p = fitTrees(cols, y, fit, cfg, s, onTree);
    for (let i = 0; i < sum.length; i++) sum[i] += p[i] / seeds;
  }
  return sum;
}

export type Result = { publicScore: number; privateScore: number; ms: number };

const trainIx = Array.from({ length: N_TRAIN }, (_, i) => i);

/** Train on the training rows, score on the two hidden halves of the test set. */
export function run(rows: Row[], cfg: Config, onProgress?: (done: number) => void): Result {
  const t0 = performance.now();
  let done = 0;
  const total = cfg.trees * cfg.seeds;
  const p = predict(rows, cfg, trainIx, cfg.seeds, () => {
    if (++done % 10 === 0) onProgress?.(done / total);
  });
  const y = rows.map((r) => r.late);
  const a = N_TRAIN;
  const b = N_TRAIN + N_PUBLIC;
  return {
    publicScore: auc(p.subarray(a, b), y.slice(a, b)),
    privateScore: auc(p.subarray(b), y.slice(b)),
    ms: performance.now() - t0,
  };
}

/** What the model would have said about training rows it was not allowed to see. */
export function honestGuesses(rows: Row[], cfg: Config): Float64Array {
  const FOLDS = 3;
  const train = rows.slice(0, N_TRAIN);
  const out = new Float64Array(N_TRAIN);
  // Features like counts need every row, so predict on all and keep the held-out fold.
  for (let k = 0; k < FOLDS; k++) {
    const fit = trainIx.filter((i) => i % FOLDS !== k);
    const p = predict(rows, cfg, fit, 1, () => {});
    for (let i = k; i < train.length; i += FOLDS) out[i] = p[i];
  }
  return out;
}
