// Rules of the game: what you can do, what it costs, where a score puts you.
import type { Config } from "./model.ts";
import type { Op } from "./ops.ts";

export const HOURS = 48;
export const TARGET = 0.91;
export const TEAMS = 1847;
export const IDEA_HOURS = 3;
export const SETTINGS_HOURS = 2;
export const HINT_HOURS = 2;
export const WALL_AT = 0.87;
/** No amount of tuning gets a private score this high, so whoever does is past the wall. */
export const PAST_WALL = 0.88;

/** The first three moves everybody makes. */
export const RUSH: { name: string; note: string; hours: number; code: string; next: (c: Config) => Config }[] = [
  {
    name: "Train a first model",
    note: "Logistic regression on the seven number columns",
    hours: 1,
    code: "model = LogisticRegression().fit(X, y)",
    next: (c) => ({ ...c, mix: { linear: 1 } }),
  },
  {
    name: "Switch to boosted trees",
    note: "100 trees, depth 3. What everyone on the forum uses",
    hours: 2,
    code: "model = LGBMClassifier(n_estimators=100, max_depth=3)",
    next: (c) => ({ ...c, mix: { trees: 1 } }),
  },
  {
    name: "Encode the area and rider columns",
    note: "Target encoding. So far the model has ignored them",
    hours: 2,
    code: 'X[["area", "rider"]] = TargetEncoder(cv=5).fit_transform(df[["area", "rider"]], y)',
    next: (c) => ({ ...c, encoding: "target" }),
  },
];

export type Call = "big" | "small" | "none";
export const CALLS: { id: Call; label: string }[] = [
  { id: "big", label: "A breakthrough" },
  { id: "small", label: "A little" },
  { id: "none", label: "Not at all" },
];
/** Half a point of AUC is a breakthrough up here. Under 0.0005 is noise. */
export const levelOf = (delta: number): Call => (delta >= 0.005 ? "big" : delta >= 0.0005 ? "small" : "none");

const LADDER: [number, number][] = [
  [0.5, 1847],
  [0.7, 1702],
  [0.76, 1540],
  [0.86, 1210],
  [0.875, 860],
  [0.88, 512],
  [0.885, 268],
  [0.89, 141],
  [0.9, 37],
  [0.905, 14],
  [0.91, 5],
  [0.918, 2],
  [0.924, 1],
];

/** The other 1,846 teams are simulated. This is the only simulated number in the game. */
export function rankOf(score: number): number {
  if (score >= LADDER[LADDER.length - 1][0]) return 1;
  for (let i = 1; i < LADDER.length; i++) {
    const [s1, r1] = LADDER[i];
    const [s0, r0] = LADDER[i - 1];
    if (score < s1) {
      const t = Math.max(0, (score - s0) / (s1 - s0));
      return Math.max(1, Math.ceil(Math.exp(Math.log(r0) + t * (Math.log(r1) - Math.log(r0)))));
    }
  }
  return 1;
}

const has = (op: Op, ...cols: string[]) => op.op === "combine" && cols.every((c) => op.terms.some((t) => t.column === c));

/** The three patterns hidden in the data. */
export const PATTERNS: { name: string; found: (op: Op) => boolean; hint: string }[] = [
  {
    name: "The weekly rhythm",
    found: (op) => (op.op === "cycle" || op.op === "sin_cos") && op.column === "day" && op.period === 7,
    hint: "Plot your errors by day. Mine look like a comb and I can’t stop looking at it.",
  },
  {
    name: "The swamped rider",
    found: (op) => op.op === "count" && op.by.includes("rider") && op.by.includes("day"),
    hint: "Click a bad day and read the riders. The same poor person keeps turning up.",
  },
  {
    name: "The impossible promise",
    found: (op) => has(op, "promised", "distance"),
    hint: "Compare promised with distance. Whoever sets those times has never looked at a map, or a kitchen.",
  },
];

/** A hint for a pattern still hidden, or nothing once they have all been given. */
export const nextHint = (ops: Op[], seen: string[]) =>
  PATTERNS.find((p) => !ops.some(p.found) && !seen.includes(p.hint))?.hint;

export const fmt = (s: number) => s.toFixed(5);
export const fmtDelta = (d: number) =>
  `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(5)}`;
export const hoursText = (h: number) => (h === 1 ? "1 hour" : `${h} hours`);
