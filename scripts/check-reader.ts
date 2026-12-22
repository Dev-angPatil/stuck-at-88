// The offline reader should understand the things people actually type.
import { describe } from "../lib/ops.ts";
import { applyIdea, START } from "../lib/model.ts";
import { readOffline } from "../lib/offline.ts";
import { currentOf } from "../lib/theory.ts";

const cases: [string, string | null][] = [
  ["weekends are worse", "cycle"],
  ["Riders get swamped with too many orders in a day", "count"],
  ["The promised time is too short for how far it is", "combine"],
  ["add a neural network", "blend"],
  ["switch to a random forest", "switch_model"],
  ["try pseudo labelling", "pseudo_label"],
  ["lower the learning rate and use more trees", "set_params"],
  ["we're overfitting, regularize", "set_params"],
  ["use SMOTE for the class imbalance", "class_weight"],
  ["drop rain and items", "drop_columns"],
  ["one-hot encode the riders", "encode_text"],
  ["remove outliers", "keep_rows"],
  ["some labels are wrong labels", "drop_noisy"],
  ["log transform distance", "log"],
  ["cyclical encoding of hour", "sin_cos"],
  ["ratio of distance to prep", "ratio"],
  ["use xgboost", null],
  ["make it better", null],
];
let bad = 0;
for (const [text, want] of cases) {
  const r = readOffline(text);
  const got = r.experiment?.op ?? null;
  if (got !== want) bad++;
  console.log(got === want ? "ok  " : "BAD ", text.padEnd(52), r.experiment ? describe(r.experiment) : r.reply);
}
// Relative ideas start from the current settings.
const deep = { ...START, depth: 7, trees: 320 };
for (const [text, ok] of [
  ["make the trees shallower", (d: number) => d < 7],
  ["go deeper", (d: number) => d > 7],
] as const) {
  const r = readOffline(text, currentOf(deep));
  const good = r.experiment !== null && ok(applyIdea(deep, r.experiment).depth);
  if (!good) bad++;
  console.log(good ? "ok  " : "BAD ", `${text} (from depth 7)`.padEnd(52), r.experiment ? describe(r.experiment) : r.reply);
}
process.exit(bad ? 1 : 0);
