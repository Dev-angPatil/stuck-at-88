// Runs every forum suggestion from the wall, so we know each one trains and what it does.
import { makeData } from "../lib/data.ts";
import { DECK } from "../lib/deck.ts";
import { applyIdea, auc, fold, FOLDS, run, START, type Config } from "../lib/model.ts";
import type { Idea } from "../lib/ops.ts";

const [shard, of] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? 1)];
const rows = makeData();
const wall: Config = { ...START, mix: { trees: 1 }, encoding: "target", trees: 160, rate: 0.08 };
const W: Idea = { op: "cycle", column: "day", period: 7 };
const L: Idea = { op: "count", by: ["rider", "day"] };
const S: Idea = { op: "combine", terms: [{ column: "prep", weight: 1 }, { column: "distance", weight: 3 }, { column: "promised", weight: -1 }] };
const net: Idea = { op: "blend", with: "net", weight: 0.4 };
const forest: Idea = { op: "blend", with: "forest", weight: 0.3 };
const cases: [string, Config][] = [
  ["= wall", wall],
  ...DECK.map((c) => [c.id, applyIdea(wall, c.idea)] as [string, Config]),
  ["only linear", applyIdea(wall, { op: "switch_model", to: "linear" })],
  ["only net", applyIdea(wall, { op: "switch_model", to: "net" })],
  ["only forest", applyIdea(wall, { op: "switch_model", to: "forest" })],
  ["frequency", applyIdea(wall, { op: "encode_text", method: "frequency" })],
  ["everything but patterns", [net, forest, { op: "average_seeds", copies: 5 } as Idea, { op: "set_params", depth: 2, trees: 300 } as Idea].reduce(applyIdea, wall)],
  ["2 patterns W+L", [W, L].reduce(applyIdea, wall)],
  ["2 patterns W+L + net", [W, L, net].reduce(applyIdea, wall)],
  ["3 patterns", [W, L, S].reduce(applyIdea, wall)],
  ["3 patterns + net", [W, L, S, net].reduce(applyIdea, wall)],
];
cases.forEach(([name, cfg], i) => {
  if (i % of !== shard) return;
  const r = run(rows, cfg);
  const cv = Array.from({ length: FOLDS }, (_, k) => {
    const ix = Array.from({ length: 3000 }, (_, j) => j).filter((j) => j % FOLDS === k);
    return auc(fold(rows, cfg, k), ix.map((j) => rows[j].late));
  });
  const mean = cv.reduce((a, b) => a + b, 0) / FOLDS;
  console.log(String(i).padStart(2), name.padEnd(26), `public ${r.publicScore.toFixed(4)}  private ${r.privateScore.toFixed(4)}  cv ${mean.toFixed(4)}  ${Math.round(r.ms)}ms`);
});
