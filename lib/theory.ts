// What comes back when an idea is read, by the AI or by the offline matcher.
import { z } from "zod";
import type { Config } from "./model.ts";
import { COLUMNS, ideaSchema } from "./ops.ts";

export const readingSchema = z.object({
  testable: z.boolean(),
  /** One sentence to the player: what will be tried, or what is missing from the idea. */
  reply: z.string().max(400),
  experiment: ideaSchema.nullable(),
});

/** What the model is set to now, so "shallower" or "more trees" has something to start from. */
export const currentSchema = z.object({
  mix: z.object({ trees: z.number(), forest: z.number(), net: z.number(), linear: z.number() }).partial(),
  encoding: z.enum(["none", "target", "onehot", "frequency"]),
  learning_rate: z.number(),
  trees: z.number(),
  depth: z.number(),
  subsample: z.number(),
  min_child: z.number(),
  l2: z.number(),
  copies: z.number(),
  early_stopping: z.boolean(),
  dropped: z.array(z.enum(COLUMNS)).max(COLUMNS.length),
});
export type Current = z.infer<typeof currentSchema>;

export const currentOf = (c: Config): Current => ({
  mix: Object.fromEntries(Object.entries(c.mix).map(([k, w]) => [k, +w.toFixed(2)])),
  encoding: c.encoding,
  learning_rate: c.rate,
  trees: c.trees,
  depth: c.depth,
  subsample: c.subsample,
  min_child: c.minChild,
  l2: c.l2,
  copies: c.seeds,
  early_stopping: c.earlyStop,
  dropped: c.drop,
});

export type Reading = z.infer<typeof readingSchema>;
export type TheoryResponse = Reading & { readBy: "ai" | "offline" };
