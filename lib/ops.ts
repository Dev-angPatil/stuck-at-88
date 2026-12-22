// The small language ideas are translated into.
// It can only describe an experiment. It never sees or sets a score.
import { z } from "zod";
import type { Row } from "./data.ts";

export const NUMERIC = ["day", "hour", "distance", "prep", "promised", "items", "rain"] as const;
export const TEXT = ["area", "rider"] as const;
export const COLUMNS = [...NUMERIC, ...TEXT] as const;
export type Numeric = (typeof NUMERIC)[number];
export type Column = (typeof COLUMNS)[number];

const numeric = z.enum(NUMERIC);
const column = z.enum(COLUMNS);
const by = z.array(column).min(1).max(3);

/** Ideas that add a column. */
export const featureSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("cycle"), column: numeric, period: z.number().min(2).max(60) }),
  z.object({ op: z.literal("sin_cos"), column: numeric, period: z.number().min(2).max(60) }),
  z.object({ op: z.literal("count"), by }),
  z.object({ op: z.literal("group_mean"), column: numeric, by }),
  z.object({ op: z.literal("relative"), column: numeric, by }),
  z.object({
    op: z.literal("combine"),
    terms: z.array(z.object({ column: numeric, weight: z.number().min(-100).max(100) })).min(2).max(5)
      // One fixed order, so the same sum written two ways counts as the same idea.
      .transform((terms) =>
        terms.sort((a, b) => Number(a.weight < 0) - Number(b.weight < 0) || Math.abs(a.weight) - Math.abs(b.weight) || a.column.localeCompare(b.column)),
      ),
  }),
  z.object({ op: z.literal("ratio"), top: numeric, bottom: numeric }),
  z.object({ op: z.literal("product"), a: numeric, b: numeric }),
  z.object({ op: z.literal("log"), column: numeric }),
  z.object({ op: z.literal("bins"), column: numeric, bins: z.number().int().min(2).max(20) }),
  z.object({ op: z.literal("range_flag"), column: numeric, min: z.number(), max: z.number() }),
  z.object({ op: z.literal("is_one_of"), column: z.enum(TEXT), values: z.array(z.string()).min(1).max(30) }),
]);

/** Ideas that change how the model is trained, or on what. */
export const trainingSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("set_params"),
    learning_rate: z.number().min(0.01).max(0.5).optional(),
    trees: z.number().int().min(20).max(500).optional(),
    depth: z.number().int().min(1).max(8).optional(),
    subsample: z.number().min(0.3).max(1).optional(),
    min_child: z.number().int().min(1).max(100).optional(),
    l2: z.number().min(0).max(50).optional(),
  }),
  z.object({ op: z.literal("early_stopping") }),
  z.object({ op: z.literal("average_seeds"), copies: z.number().int().min(2).max(9) }),
  z.object({ op: z.literal("blend"), with: z.enum(["linear", "net", "forest"]), weight: z.number().min(0.05).max(0.9) }),
  z.object({ op: z.literal("switch_model"), to: z.enum(["linear", "net", "forest", "trees"]) }),
  z.object({ op: z.literal("encode_text"), method: z.enum(["target", "onehot", "frequency"]) }),
  z.object({ op: z.literal("drop_columns"), columns: z.array(column).min(1).max(8) }),
  z.object({ op: z.literal("keep_rows"), column: numeric, min: z.number(), max: z.number() }),
  z.object({ op: z.literal("drop_noisy"), percent: z.number().min(1).max(20) }),
  z.object({ op: z.literal("class_weight") }),
  z.object({ op: z.literal("pseudo_label") }),
]);

export const ideaSchema = z.union([featureSchema, trainingSchema]);
export type Op = z.infer<typeof featureSchema>;
export type TrainingOp = z.infer<typeof trainingSchema>;
export type Idea = Op | TrainingOp;

export const isFeature = (idea: Idea): idea is Op => featureSchema.safeParse(idea).success;

const num = (row: Row, c: Numeric) => row[c] as number;
const keyOf = (row: Row, cols: readonly string[]) => cols.map((c) => row[c as keyof Row]).join("|");
type Vec = Float64Array<ArrayBuffer>;

function groupMean(rows: Row[], c: Numeric, cols: Column[]): Vec {
  const m = new Map<string, [number, number]>();
  for (const r of rows) {
    const k = keyOf(r, cols);
    const e = m.get(k) ?? [0, 0];
    e[0] += num(r, c);
    e[1]++;
    m.set(k, e);
  }
  return Float64Array.from(rows, (r) => {
    const e = m.get(keyOf(r, cols))!;
    return e[0] / e[1];
  });
}

/** Turn an idea into real columns, computed from inputs only (never `late`). */
export function applyOp(op: Op, rows: Row[]): Vec[] {
  const each = (f: (r: Row) => number) => [Float64Array.from(rows, f)];
  switch (op.op) {
    case "cycle":
      return each((r) => num(r, op.column) % op.period);
    case "sin_cos": {
      const a = (r: Row) => (2 * Math.PI * num(r, op.column)) / op.period;
      return [Float64Array.from(rows, (r) => Math.sin(a(r))), Float64Array.from(rows, (r) => Math.cos(a(r)))];
    }
    case "count": {
      const m = new Map<string, number>();
      for (const r of rows) m.set(keyOf(r, op.by), (m.get(keyOf(r, op.by)) ?? 0) + 1);
      return each((r) => m.get(keyOf(r, op.by))!);
    }
    case "group_mean":
      return [groupMean(rows, op.column, op.by)];
    case "relative": {
      const g = groupMean(rows, op.column, op.by);
      return [Float64Array.from(rows, (r, i) => num(r, op.column) - g[i])];
    }
    case "combine":
      return each((r) => op.terms.reduce((s, t) => s + t.weight * num(r, t.column), 0));
    case "ratio":
      return each((r) => num(r, op.top) / Math.max(num(r, op.bottom), 0.1));
    case "product":
      return each((r) => num(r, op.a) * num(r, op.b));
    case "log":
      return each((r) => Math.log1p(Math.max(0, num(r, op.column))));
    case "bins": {
      const v = rows.map((r) => num(r, op.column));
      const lo = Math.min(...v);
      const hi = Math.max(...v);
      return each((r) => Math.min(op.bins - 1, Math.floor(((num(r, op.column) - lo) / (hi - lo)) * op.bins)));
    }
    case "range_flag":
      return each((r) => (num(r, op.column) >= op.min && num(r, op.column) <= op.max ? 1 : 0));
    case "is_one_of": {
      const v = new Set(op.values.map((s) => s.toLowerCase()));
      return each((r) => (v.has(String(r[op.column]).toLowerCase()) ? 1 : 0));
    }
  }
}

const list = (a: readonly string[], join = "and") =>
  a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} ${join} ${a[a.length - 1]}`;
const MODEL = { linear: "a linear model", net: "a neural network", forest: "a random forest", trees: "boosted trees" };
const PARAM: Record<string, string> = {
  learning_rate: "learning rate",
  trees: "trees",
  depth: "depth",
  subsample: "subsample",
  min_child: "rows per leaf",
  l2: "L2",
};
const params = (op: Extract<Idea, { op: "set_params" }>) =>
  Object.entries(op).filter(([k, v]) => k !== "op" && v !== undefined) as [string, number][];

/** Plain-language description of what will actually be done. */
export function describe(idea: Idea): string {
  switch (idea.op) {
    case "cycle":
      return `${idea.column}, repeating every ${idea.period}`;
    case "sin_cos":
      return `${idea.column} as a circle of ${idea.period}`;
    case "count":
      return `orders with the same ${list(idea.by)}`;
    case "group_mean":
      return `average ${idea.column} for the same ${list(idea.by)}`;
    case "relative":
      return `${idea.column} compared with the same ${list(idea.by)}`;
    case "combine":
      return idea.terms
        .map((t, i) => {
          const w = Math.abs(t.weight);
          const s = `${w === 1 ? "" : `${w} × `}${t.column}`;
          return i === 0 ? (t.weight < 0 ? `−${s}` : s) : `${t.weight < 0 ? "−" : "+"} ${s}`;
        })
        .join(" ");
    case "ratio":
      return `${idea.top} ÷ ${idea.bottom}`;
    case "product":
      return `${idea.a} × ${idea.b}`;
    case "log":
      return `log of ${idea.column}`;
    case "bins":
      return `${idea.column} in ${idea.bins} bins`;
    case "range_flag":
      return `is ${idea.column} ${idea.min === idea.max ? idea.min : `${idea.min} to ${idea.max}`}`;
    case "is_one_of":
      return `is ${idea.column} ${list(idea.values, "or")}`;
    case "set_params":
      return params(idea).map(([k, v]) => `${PARAM[k]} ${v}`).join(", ") || "same settings";
    case "early_stopping":
      return "early stopping";
    case "average_seeds":
      return `average of ${idea.copies} copies`;
    case "blend":
      return `blend with ${MODEL[idea.with]}`;
    case "switch_model":
      return `switch to ${MODEL[idea.to]}`;
    case "encode_text":
      return { target: "target encoding", onehot: "one-hot encoding", frequency: "frequency encoding" }[idea.method];
    case "drop_columns":
      return `drop ${list(idea.columns)}`;
    case "keep_rows":
      return `train only on ${idea.column} ${idea.min} to ${idea.max}`;
    case "drop_noisy":
      return `drop the ${idea.percent}% most suspicious labels`;
    case "class_weight":
      return "balanced class weights";
    case "pseudo_label":
      return "pseudo-labels from the test set";
  }
}

const q = (a: readonly string[]) => a.map((s) => `"${s}"`).join(", ");

/** The same idea, as you would write it in a notebook. */
export function toCode(idea: Idea): string {
  switch (idea.op) {
    case "cycle":
      return `df["${idea.column}_cycle"] = df["${idea.column}"] % ${idea.period}`;
    case "sin_cos":
      return `a = 2 * np.pi * df["${idea.column}"] / ${idea.period}\ndf["sin"], df["cos"] = np.sin(a), np.cos(a)`;
    case "count":
      return `df["n_orders"] = df.groupby([${q(idea.by)}])["id"].transform("count")`;
    case "group_mean":
      return `df["${idea.column}_avg"] = df.groupby([${q(idea.by)}])["${idea.column}"].transform("mean")`;
    case "relative":
      return `avg = df.groupby([${q(idea.by)}])["${idea.column}"].transform("mean")\ndf["${idea.column}_rel"] = df["${idea.column}"] - avg`;
    case "combine":
      return `df["gap"] = ${idea.terms
        .map((t, i) => {
          const w = Math.abs(t.weight);
          const s = `${w === 1 ? "" : `${w} * `}df["${t.column}"]`;
          return i === 0 ? (t.weight < 0 ? `-${s}` : s) : `${t.weight < 0 ? "-" : "+"} ${s}`;
        })
        .join(" ")}`;
    case "ratio":
      return `df["ratio"] = df["${idea.top}"] / df["${idea.bottom}"]`;
    case "product":
      return `df["product"] = df["${idea.a}"] * df["${idea.b}"]`;
    case "log":
      return `df["log_${idea.column}"] = np.log1p(df["${idea.column}"])`;
    case "bins":
      return `df["${idea.column}_bin"] = pd.cut(df["${idea.column}"], ${idea.bins}, labels=False)`;
    case "range_flag":
      return `df["flag"] = df["${idea.column}"].between(${idea.min}, ${idea.max})`;
    case "is_one_of":
      return `df["flag"] = df["${idea.column}"].isin([${q(idea.values)}])`;
    case "set_params":
      return `model.set_params(${params(idea)
        .map(([k, v]) => `${{ trees: "n_estimators", depth: "max_depth", min_child: "min_child_samples", l2: "reg_lambda" }[k] ?? k}=${v}`)
        .join(", ")})`;
    case "early_stopping":
      return `model.fit(X, y, eval_set=[(X_val, y_val)],\n          callbacks=[lgb.early_stopping(20)])`;
    case "average_seeds":
      return `preds = np.mean([fit(seed=s).predict(X_test) for s in range(${idea.copies})], axis=0)`;
    case "blend":
      return `preds = ${+(1 - idea.weight).toFixed(2)} * preds + ${idea.weight} * ${idea.with}.predict_proba(X_test)[:, 1]`;
    case "switch_model":
      return `model = ${{ linear: "LogisticRegression()", net: "MLPClassifier((24,))", forest: "RandomForestClassifier(120)", trees: "LGBMClassifier()" }[idea.to]}`;
    case "encode_text":
      return {
        target: `X = TargetEncoder(cv=5).fit_transform(df[["area", "rider"]], y)`,
        onehot: `X = pd.get_dummies(df, columns=["area", "rider"])`,
        frequency: `df["rider_freq"] = df["rider"].map(df["rider"].value_counts())`,
      }[idea.method];
    case "drop_columns":
      return `X = X.drop(columns=[${q(idea.columns)}])`;
    case "keep_rows":
      return `train = train[train["${idea.column}"].between(${idea.min}, ${idea.max})]`;
    case "drop_noisy":
      return `miss = (y - oof).abs()\ntrain = train[miss < miss.quantile(${(1 - idea.percent / 100).toFixed(2)})]`;
    case "class_weight":
      return `model.set_params(class_weight="balanced")`;
    case "pseudo_label":
      return `sure = test[(p > 0.95) | (p < 0.05)]\ntrain = pd.concat([train, sure.assign(late=p.round())])`;
  }
}
