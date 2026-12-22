// What people on the forum swear by. Real suggestions, and each one really runs.
import type { Idea } from "./ops.ts";

export type Card = { id: string; who: string; says: string; idea: Idea };

export const DECK: Card[] = [
  { id: "net", who: "gradient_dissent", says: "Put a small neural net next to the trees. They make different mistakes.", idea: { op: "blend", with: "net", weight: 0.3 } },
  { id: "pseudo", who: "free_labels", says: "Pseudo-label the test set. It’s free data.", idea: { op: "pseudo_label" } },
  { id: "sincos", who: "unit_circle", says: "Sin and cos the hour. 23:00 and midnight are neighbours.", idea: { op: "sin_cos", column: "hour", period: 24 } },
  { id: "log", who: "log_everything", says: "Distance is skewed. Take the log.", idea: { op: "log", column: "distance" } },
  { id: "drop", who: "less_is_more", says: "Drop rain and items. They’re noise.", idea: { op: "drop_columns", columns: ["rain", "items"] } },
  { id: "noisy", who: "trust_no_label", says: "Some labels are just wrong. Throw out the worst 5%.", idea: { op: "drop_noisy", percent: 5 } },
  { id: "slow", who: "lr_halver", says: "Halve the learning rate, double the trees. Works every time.", idea: { op: "set_params", learning_rate: 0.04, trees: 320 } },
  { id: "l2", who: "ridge_walker", says: "You’re overfitting. Turn the L2 way up.", idea: { op: "set_params", l2: 25 } },
  { id: "forest", who: "random_forrest", says: "Blend in a random forest. Boring and undefeated.", idea: { op: "blend", with: "forest", weight: 0.3 } },
  { id: "onehot", who: "dummy_variable", says: "Target encoding leaks. One-hot everything.", idea: { op: "encode_text", method: "onehot" } },
  { id: "early", who: "patience_20", says: "No early stopping? You’re guessing.", idea: { op: "early_stopping" } },
  { id: "balance", who: "class_act", says: "Balance the classes before you do anything else.", idea: { op: "class_weight" } },
  { id: "seeds", who: "seed_42", says: "Average eight seeds and go to bed.", idea: { op: "average_seeds", copies: 8 } },
  { id: "wet", who: "interaction_hero", says: "Rain times distance. Long wet rides are slow, obviously.", idea: { op: "product", a: "rain", b: "distance" } },
  { id: "deep", who: "depth_charge", says: "Depth 3 is for cowards. Go to 7.", idea: { op: "set_params", depth: 7 } },
  { id: "outliers", who: "clip_it", says: "Anything past 8 km is an outlier. Cut it.", idea: { op: "keep_rows", column: "distance", min: 0, max: 8 } },
  { id: "stumps", who: "occam", says: "Shallow trees, more of them. Depth 2 generalises.", idea: { op: "set_params", depth: 2, trees: 300 } },
  { id: "bins", who: "bucket_list", says: "Bin the hour into meal times.", idea: { op: "bins", column: "hour", bins: 4 } },
];
