// The small language the AI translates theories into.
// It can only describe an experiment. It never sees or sets a score.
import { z } from "zod";
import type { Row } from "./data.ts";

export const NUMERIC = [
  "day",
  "hour",
  "distance",
  "prep",
  "promised",
  "items",
  "rain",
] as const;
export const TEXT = ["area", "rider"] as const;
export const COLUMNS = [...NUMERIC, ...TEXT] as const;

const numeric = z.enum(NUMERIC);
const column = z.enum(COLUMNS);

export const opSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("cycle"),
    column: numeric,
    period: z.number().describe("Length of the repeating cycle"),
  }),
  z.object({
    op: z.literal("count"),
    by: z.array(column).describe("Count rows sharing the same values of these columns"),
  }),
  z.object({
    op: z.literal("group_mean"),
    column: numeric,
    by: z.array(column),
  }),
  z.object({
    op: z.literal("combine"),
    terms: z
      .array(z.object({ column: numeric, weight: z.number() }))
      .describe("Weighted sum of columns, e.g. prep + 3*distance - promised"),
  }),
  z.object({ op: z.literal("ratio"), top: numeric, bottom: numeric }),
  z.object({ op: z.literal("product"), a: numeric, b: numeric }),
  z.object({
    op: z.literal("range_flag"),
    column: numeric,
    min: z.number(),
    max: z.number(),
  }),
  z.object({
    op: z.literal("is_one_of"),
    column: z.enum(TEXT),
    values: z.array(z.string()),
  }),
]);

export type Op = z.infer<typeof opSchema>;

const num = (row: Row, c: (typeof NUMERIC)[number]) => row[c] as number;
const keyOf = (row: Row, by: readonly string[]) =>
  by.map((c) => row[c as keyof Row]).join("|");

/** Reject shapes that parse but make no sense. Returns a reason or null. */
export function problemWith(op: Op): string | null {
  if (op.op === "cycle" && !(op.period >= 2 && op.period <= 60))
    return "The cycle has to be between 2 and 60 long.";
  if ((op.op === "count" || op.op === "group_mean") && !(op.by.length >= 1 && op.by.length <= 3))
    return "Group by one to three columns.";
  if (op.op === "combine" && !(op.terms.length >= 2 && op.terms.length <= 5))
    return "Combine two to five columns.";
  if (op.op === "range_flag" && !(op.min <= op.max)) return "That range is empty.";
  if (op.op === "is_one_of" && op.values.length === 0) return "No values to match.";
  return null;
}

/** Turn an op into real feature columns, computed from inputs only (never `late`). */
export function applyOp(op: Op, rows: Row[]): Float64Array<ArrayBuffer> {
  switch (op.op) {
    case "cycle": {
      const p = op.period;
      return Float64Array.from(rows, (r) => ((num(r, op.column) % p) + p) % p);
    }
    case "count": {
      const m = new Map<string, number>();
      for (const r of rows) m.set(keyOf(r, op.by), (m.get(keyOf(r, op.by)) ?? 0) + 1);
      return Float64Array.from(rows, (r) => m.get(keyOf(r, op.by))!);
    }
    case "group_mean": {
      const m = new Map<string, [number, number]>();
      for (const r of rows) {
        const k = keyOf(r, op.by);
        const e = m.get(k) ?? [0, 0];
        e[0] += num(r, op.column);
        e[1]++;
        m.set(k, e);
      }
      return Float64Array.from(rows, (r) => {
        const e = m.get(keyOf(r, op.by))!;
        return e[0] / e[1];
      });
    }
    case "combine":
      return Float64Array.from(rows, (r) =>
        op.terms.reduce((s, t) => s + t.weight * num(r, t.column), 0),
      );
    case "ratio":
      return Float64Array.from(rows, (r) => num(r, op.top) / Math.max(num(r, op.bottom), 0.1));
    case "product":
      return Float64Array.from(rows, (r) => num(r, op.a) * num(r, op.b));
    case "range_flag":
      return Float64Array.from(rows, (r) =>
        num(r, op.column) >= op.min && num(r, op.column) <= op.max ? 1 : 0,
      );
    case "is_one_of": {
      const v = new Set(op.values.map((s) => s.toLowerCase()));
      return Float64Array.from(rows, (r) => (v.has(String(r[op.column]).toLowerCase()) ? 1 : 0));
    }
  }
}

/** Plain-language description of what will actually be computed. */
export function describeOp(op: Op): string {
  switch (op.op) {
    case "cycle":
      return `${op.column}, repeating every ${op.period}`;
    case "count":
      return `number of orders with the same ${op.by.join(" and ")}`;
    case "group_mean":
      return `average ${op.column} for the same ${op.by.join(" and ")}`;
    case "combine":
      return op.terms
        .map((t, i) => {
          const w = Math.abs(t.weight);
          const s = `${w === 1 ? "" : `${w} × `}${t.column}`;
          return i === 0 ? (t.weight < 0 ? `−${s}` : s) : `${t.weight < 0 ? "−" : "+"} ${s}`;
        })
        .join(" ");
    case "ratio":
      return `${op.top} ÷ ${op.bottom}`;
    case "product":
      return `${op.a} × ${op.b}`;
    case "range_flag":
      return op.min === op.max
        ? `whether ${op.column} is ${op.min}`
        : `whether ${op.column} is ${op.min} to ${op.max}`;
    case "is_one_of":
      return `whether ${op.column} is ${op.values.join(" or ")}`;
  }
}
