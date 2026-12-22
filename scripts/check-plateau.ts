// Proves the wall is real: easy moves stall below 0.89, the three hidden patterns clear 0.91.
import { makeData } from "../lib/data.ts";
import { run, START, type Config } from "../lib/model.ts";
import type { Op } from "../lib/ops.ts";

const seed = Number(process.argv[2] ?? 88);
const rows = makeData(seed);
const f = (n: number) => n.toFixed(5);
const show = (name: string, cfg: Config) => {
  const r = run(rows, cfg);
  console.log(name.padEnd(34), f(r.publicScore), f(r.privateScore), `${Math.round(r.ms)}ms`);
  return r;
};

console.log("late rate", (rows.reduce((s, r) => s + r.late, 0) / rows.length).toFixed(3));
console.log("experiment".padEnd(34), "public ", "private");
show("sample submission", START);
show("linear", { ...START, mix: { linear: 1 } });
const trees: Config = { ...START, mix: { trees: 1 } };
show("trees", trees);
const enc: Config = { ...trees, encoding: "target" };
show("+ text columns", enc);
const tuned: Config = { ...enc, trees: 160, rate: 0.08 };
show("+ more trees", tuned);
show("bigger (deep)", { ...tuned, depth: 7, trees: 300 });
const ens: Config = { ...tuned, seeds: 4 };
show("+ ensemble of 4", ens);

const weekend: Op = { op: "cycle", column: "day", period: 7 };
const load: Op = { op: "count", by: ["rider", "day"] };
const squeeze: Op = {
  op: "combine",
  terms: [
    { column: "prep", weight: 1 },
    { column: "distance", weight: 3 },
    { column: "promised", weight: -1 },
  ],
};
const w = (name: string, ops: Op[]) => show(name, { ...ens, ops });
w("weekend", [weekend]);
w("rider load", [load]);
w("squeeze", [squeeze]);
w("weekend + load", [weekend, load]);
w("weekend + squeeze", [weekend, squeeze]);
w("load + squeeze", [load, squeeze]);
w("all three", [weekend, load, squeeze]);
w("dud: distance x rain", [{ op: "product", a: "distance", b: "rain" }]);
w("dud: items per prep", [{ op: "ratio", top: "items", bottom: "prep" }]);

// Imperfect versions of the right idea should still help.
w("weekend as a flag only on day 7", [{ op: "cycle", column: "day", period: 14 }]);
w("promised / distance", [{ op: "ratio", top: "promised", bottom: "distance" }]);
w("all three, rough weights", [
  weekend,
  load,
  { op: "combine", terms: [
    { column: "prep", weight: 1 },
    { column: "distance", weight: 4 },
    { column: "promised", weight: -1 },
  ] },
]);
