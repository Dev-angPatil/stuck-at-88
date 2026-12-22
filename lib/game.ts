// Rules of the game: what you can do, what it costs, where a score puts you.
import { rng } from "./data.ts";
import type { Config } from "./model.ts";
import type { Op } from "./ops.ts";

export const HOURS = 48;
export const TARGET = 0.91;
export const TEAMS = 1847;
export const THEORY_HOURS = 4;
export const FORUM_HOURS = 2;
export const WALL_AT = 0.87;

export type Move = {
  id: "first" | "trees" | "text" | "tune" | "blend" | "bigger";
  name: string;
  note: string;
  hours: number;
};

export const RUSH: Move[] = [
  { id: "first", name: "Train a first model", note: "A straight-line fit on the numbers", hours: 1 },
  { id: "trees", name: "Switch to boosted trees", note: "What everyone on the forum uses", hours: 2 },
  { id: "text", name: "Use the area and rider columns", note: "So far the model has ignored them", hours: 2 },
];

export const GRIND: Move[] = [
  { id: "tune", name: "Tune the settings", note: "Try another set of numbers", hours: 4 },
  { id: "blend", name: "Blend more models", note: "Average a few extra copies", hours: 5 },
  { id: "bigger", name: "Go bigger", note: "Deeper trees, and more of them", hours: 6 },
];

/** Which settings the nth attempt at a move tries. */
export function applyMove(cfg: Config, id: Move["id"], nth: number): Config {
  switch (id) {
    case "first":
      return { ...cfg, model: "linear" };
    case "trees":
      return { ...cfg, model: "trees" };
    case "text":
      return { ...cfg, encodeText: true };
    case "tune": {
      if (nth === 0) return { ...cfg, trees: 160, rate: 0.08 };
      const r = rng(nth * 101 + 7);
      return {
        ...cfg,
        trees: 120 + 20 * Math.floor(r() * 8),
        rate: Math.round((0.04 + r() * 0.06) * 100) / 100,
        depth: 3 + Math.floor(r() * 2),
        subsample: Math.round((0.6 + r() * 0.35) * 100) / 100,
        minChild: 5 + Math.floor(r() * 25),
      };
    }
    case "blend":
      return { ...cfg, seeds: Math.min(cfg.seeds + 2, 9) };
    case "bigger":
      return { ...cfg, depth: Math.min(cfg.depth + 3, 8), trees: Math.min(cfg.trees + 120, 360) };
  }
}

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

const FORUM: { solved: (op: Op) => boolean; post: string }[] = [
  {
    solved: (op) => op.op === "cycle",
    post: "“Plot your errors by day. Mine look like a comb and I can’t stop looking at it.”",
  },
  {
    solved: (op) => op.op === "count" && op.by.includes("rider") && op.by.includes("day"),
    post: "“Click a bad day and read the riders. The same poor person keeps turning up.”",
  },
  {
    solved: (op) =>
      op.op === "combine" && op.terms.some((t) => t.column === "promised") && op.terms.length > 1,
    post: "“Whoever sets the promised times has never looked at the prep time or the map.”",
  },
];

export function forumPost(ops: Op[], alreadyRead: string[]): string {
  const open = FORUM.filter((f) => !ops.some(f.solved));
  return (
    open.find((f) => !alreadyRead.includes(f.post))?.post ??
    open[0]?.post ??
    "“Nothing left to say. Whatever you’re doing, stop reading and submit.”"
  );
}

export const fmt = (s: number) => s.toFixed(5);
export const fmtDelta = (d: number) =>
  `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(5)}`;
export const hoursText = (h: number) => (h === 1 ? "1 hour" : `${h} hours`);
