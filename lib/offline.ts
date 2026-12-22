// A plain keyword matcher, used only when no AI model is reachable.
// It understands far less than the AI does, and the screen says so.
import { NUMERIC, type Column, type Idea, type Numeric } from "./ops.ts";
import { START } from "./model.ts";
import { currentOf, type Current, type Reading } from "./theory.ts";

const AREAS = ["Old Town", "Riverside", "Station Road", "Hill View", "Tech Park", "Lakeside", "Market", "University"];
const WORDS: Record<Column, RegExp> = {
  day: /\bdays?\b/,
  hour: /\bhours?\b|time of day/,
  distance: /\bdistances?\b|\bfar\b|\bkm\b/,
  prep: /\bprep\b|\bkitchen\b|\bcook/,
  promised: /\bpromis/,
  items: /\bitems?\b/,
  rain: /\brain/,
  area: /\bareas?\b/,
  rider: /\briders?\b/,
};

const yes = (reply: string, experiment: Idea): Reading => ({ testable: true, reply, experiment });
const no = (reply: string): Reading => ({ testable: false, reply, experiment: null });

export function readOffline(text: string, now: Current = currentOf(START)): Reading {
  const t = text.toLowerCase();
  const cols = (Object.keys(WORDS) as Column[]).filter((c) => WORDS[c].test(t));
  const nums = cols.filter((c): c is Numeric => (NUMERIC as readonly string[]).includes(c));
  const figure = Number(t.match(/\d+(\.\d+)?/)?.[0]);

  const moreTrees = Math.min(500, now.trees * 2);

  // Models
  const only = /\b(switch|only|instead|replace)\b/.test(t);
  for (const [re, name] of [
    [/neural|\bnets?\b|\bmlp\b|deep learning/, "net"],
    [/random forest|\bforest\b/, "forest"],
    [/logistic|linear (model|regression)/, "linear"],
  ] as const)
    if (re.test(t))
      return only
        ? yes("Switching the whole model.", { op: "switch_model", to: name })
        : yes("Blending it in at 30%.", { op: "blend", with: name, weight: 0.3 });
  if (/xgboost|lightgbm|lgbm|catboost|gradient boost/.test(t)) return no("You’re already using boosted trees. What would you change about them?");

  // Training
  if (/pseudo/.test(t)) return yes("Labelling the test rows the model is sure about, then training again.", { op: "pseudo_label" });
  if (/early.?stop/.test(t)) return yes("Stopping when the validation loss stops improving.", { op: "early_stopping" });
  if (/one.?hot|dummies/.test(t)) return yes("One column per area and rider.", { op: "encode_text", method: "onehot" });
  if (/target.?encod|mean.?encod/.test(t)) return yes("Average lateness per area and rider.", { op: "encode_text", method: "target" });
  if (/frequency.?encod|count.?encod/.test(t)) return yes("How common each area and rider is.", { op: "encode_text", method: "frequency" });
  if (/imbalanc|class.?weight|balance|smote|upsampl/.test(t)) return yes("Weighting late and on-time orders equally.", { op: "class_weight" });
  if (/(wrong|noisy|bad|dirty|suspicious).{0,12}label|mislabel/.test(t))
    return yes("Dropping the labels the model finds least believable.", { op: "drop_noisy", percent: 5 });
  if (/seed|bagging/.test(t)) return yes("Averaging several copies.", { op: "average_seeds", copies: Math.min(9, Math.max(2, Math.round(figure) || 5)) });
  if (/regulari|\bl2\b|lambda|overfit/.test(t)) return yes("Turning the L2 penalty up.", { op: "set_params", l2: Math.min(50, Math.max(20, now.l2 * 2)) });
  if (/learning.?rate/.test(t))
    return yes("Changing the learning rate.", {
      op: "set_params",
      learning_rate: figure >= 0.01 && figure <= 0.5 ? figure : +(/high|faster|rais|increase|bigger/.test(t) ? Math.min(0.5, now.learning_rate * 2) : Math.max(0.01, now.learning_rate / 2)).toFixed(3),
      ...(/more trees/.test(t) ? { trees: moreTrees } : {}),
    });
  if (/shallow/.test(t))
    return now.depth > 1
      ? yes("Shallower trees.", { op: "set_params", depth: figure >= 1 && figure < now.depth ? Math.round(figure) : now.depth - 1 })
      : no("Your trees are already as shallow as they go.");
  if (/deep|depth/.test(t)) return yes("Changing the tree depth.", { op: "set_params", depth: figure >= 1 && figure <= 8 ? Math.round(figure) : Math.min(8, now.depth + 2) });
  if (/more trees/.test(t)) return yes("More trees.", { op: "set_params", trees: moreTrees });
  if (/\b(drop|remove|delete|ignore)\b/.test(t) && cols.length) return yes("Taking those columns away.", { op: "drop_columns", columns: cols });
  if (/outlier/.test(t)) return yes("Training without the longest trips.", { op: "keep_rows", column: "distance", min: 0, max: 8 });

  // The data
  if (/promis|deadline|estimate/.test(t) && /distance|far|km|prep|kitchen|short|tight|unrealistic|impossible|enough/.test(t))
    return yes("Comparing the time an order needs with the time promised.", {
      op: "combine",
      terms: [{ column: "prep", weight: 1 }, { column: "distance", weight: 3 }, { column: "promised", weight: -1 }],
    });
  if (/rider|driver|courier/.test(t) && /many|busy|load|overwork|swamp|too much|orders|same day|count|tired/.test(t))
    return yes("Counting how many orders each rider had that day.", { op: "count", by: ["rider", "day"] });
  const every = t.match(/every (\d+)/);
  if (every && +every[1] >= 2 && +every[1] <= 60) return yes("Testing a repeating cycle.", { op: "cycle", column: "day", period: +every[1] });
  if (/week|saturday|sunday|friday|monday/.test(t)) return yes("Testing a weekly cycle.", { op: "cycle", column: "day", period: 7 });
  if (/\bsin\b|\bcos\b|cyclic/.test(t)) return yes("Bending the hour into a circle.", { op: "sin_cos", column: nums[0] ?? "hour", period: nums[0] === "day" ? 7 : 24 });
  if (/\blog\b|skew/.test(t)) return yes("Taking the log.", { op: "log", column: nums[0] ?? "distance" });
  if (/\bbins?\b|bucket/.test(t)) return yes("Cutting it into bins.", { op: "bins", column: nums[0] ?? "hour", bins: 5 });
  const area = AREAS.filter((a) => t.includes(a.toLowerCase()));
  if (area.length) return yes("Giving those areas their own flag.", { op: "is_one_of", column: "area", values: area });
  if (nums.length >= 2)
    return /ratio|divid|\bper\b/.test(t)
      ? yes("Dividing one by the other.", { op: "ratio", top: nums[0], bottom: nums[1] })
      : yes("Multiplying them together.", { op: "product", a: nums[0], b: nums[1] });
  return no("Name the columns involved, or a technique to try. Which orders run late, and what do they share?");
}
