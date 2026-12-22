// What comes back when a player's theory is read, by the AI or by the offline matcher.
import { z } from "zod";
import { opSchema } from "./ops.ts";

export const readingSchema = z.object({
  testable: z.boolean(),
  /** One sentence to the player: what will be tried, or what is missing from the theory. */
  reply: z.string().max(400),
  experiment: opSchema.nullable(),
});

export type Reading = z.infer<typeof readingSchema>;
export type TheoryResponse = Reading & { readBy: "ai" | "offline" };
