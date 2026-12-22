/// <reference lib="webworker" />
// Trains off the main thread. Private scores stay in here until the reveal.
import { makeData } from "./data.ts";
import { fold, run, type Config, type CurvePoint } from "./model.ts";

export type Job =
  | { kind: "run"; cfg: Config }
  | { kind: "fold"; cfg: Config; k: number }
  | { kind: "reveal"; cfg: Config };

export type Reply =
  | { id: number; kind: "progress"; done: number }
  | { id: number; kind: "curve"; point: CurvePoint }
  | { id: number; kind: "scored"; score: number; leans: [string, number][] }
  | { id: number; kind: "folded"; guesses: Float64Array };

const rows = makeData();
const post = (m: Reply) => self.postMessage(m);

self.onmessage = (e: MessageEvent<Job & { id: number }>) => {
  const job = e.data;
  const { id, cfg } = job;
  if (job.kind === "fold") {
    const onCurve = job.k === 0 ? (point: CurvePoint) => post({ id, kind: "curve", point }) : undefined;
    post({ id, kind: "folded", guesses: fold(rows, cfg, job.k, onCurve) });
    return;
  }
  const r = run(rows, cfg, (done) => post({ id, kind: "progress", done }));
  post({ id, kind: "scored", score: job.kind === "reveal" ? r.privateScore : r.publicScore, leans: r.leans });
};
