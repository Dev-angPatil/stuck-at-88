import { z } from "zod";
import { START } from "../../../lib/model.ts";
import { readOffline } from "../../../lib/offline.ts";
import { online, readWithAI } from "../../../lib/reader.ts";
import { currentOf, currentSchema, type TheoryResponse } from "../../../lib/theory.ts";

export const maxDuration = 30;

const bodySchema = z.object({
  theory: z.string().trim().min(3).max(300),
  evidence: z.array(z.string().max(160)).max(3).default([]),
  current: currentSchema.default(currentOf(START)),
});

export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Write between 3 and 300 characters." }, { status: 400 });
  const { theory, evidence, current } = body.data;

  if (online) {
    try {
      const answer: TheoryResponse = { ...(await readWithAI(theory, evidence, current)), readBy: "ai" };
      return Response.json(answer);
    } catch {
      console.error("No model answered. Using the keyword matcher.");
    }
  }
  const answer: TheoryResponse = { ...readOffline(theory, current), readBy: "offline" };
  return Response.json(answer);
}
