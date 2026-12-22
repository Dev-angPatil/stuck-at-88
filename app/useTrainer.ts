"use client";
import { useCallback, useEffect, useRef } from "react";
import { N_TRAIN } from "../lib/data.ts";
import { auc, FOLDS, type Config, type CurvePoint } from "../lib/model.ts";
import type { Job, Reply } from "../lib/worker.ts";

export type Outcome = {
  score: number;
  leans: [string, number][];
  /** Cross-validation: mean and spread across folds. */
  cv: number;
  spread: number;
  /** What the model said about each training row it was not allowed to see. */
  guesses: Float64Array;
};

type Listener = { on: (r: Reply) => void; fail: (e: Error) => void };

/** One worker for the full fit and one per fold, so cross-validation costs no extra waiting. */
export function useTrainer(late: number[]) {
  const pool = useRef<Worker[]>([]);
  const waiting = useRef(new Map<number, Listener>());
  const next = useRef(1);

  useEffect(() => {
    const jobs = waiting.current;
    pool.current = Array.from({ length: FOLDS + 1 }, () => {
      const w = new Worker(new URL("../lib/worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<Reply>) => jobs.get(e.data.id)?.on(e.data);
      w.onerror = (e) => {
        for (const j of jobs.values()) j.fail(new Error(e.message || "Training stopped"));
        jobs.clear();
      };
      return w;
    });
    return () => pool.current.forEach((w) => w.terminate());
  }, []);

  const ask = useCallback(<K extends Reply["kind"]>(at: number, job: Job, want: K, on?: (r: Reply) => void) => {
    const id = next.current++;
    return new Promise<Extract<Reply, { kind: K }>>((resolve, reject) => {
      waiting.current.set(id, {
        on: (r) => {
          if (r.kind === want) {
            waiting.current.delete(id);
            resolve(r as Extract<Reply, { kind: K }>);
          } else on?.(r);
        },
        fail: reject,
      });
      pool.current[at].postMessage({ ...job, id });
    });
  }, []);

  const train = useCallback(
    async (cfg: Config, onProgress: (d: number) => void, onCurve: (p: CurvePoint) => void): Promise<Outcome> => {
      const [full, ...parts] = await Promise.all([
        ask(0, { kind: "run", cfg }, "scored", (r) => r.kind === "progress" && onProgress(r.done)),
        ...Array.from({ length: FOLDS }, (_, k) =>
          ask(k + 1, { kind: "fold", cfg, k }, "folded", (r) => r.kind === "curve" && onCurve(r.point)),
        ),
      ]);
      const guesses = new Float64Array(N_TRAIN);
      const scores = parts.map((p, k) => {
        const y = [];
        for (let j = 0; j < p.guesses.length; j++) {
          guesses[k + j * FOLDS] = p.guesses[j];
          y.push(late[k + j * FOLDS]);
        }
        return auc(p.guesses, y);
      });
      const cv = scores.reduce((a, b) => a + b, 0) / FOLDS;
      const spread = Math.sqrt(scores.reduce((a, b) => a + (b - cv) ** 2, 0) / FOLDS);
      return { score: full.score, leans: full.leans, cv, spread, guesses };
    },
    [ask, late],
  );

  const reveal = useCallback(async (cfg: Config) => (await ask(0, { kind: "reveal", cfg }, "scored")).score, [ask]);
  return { train, reveal };
}
