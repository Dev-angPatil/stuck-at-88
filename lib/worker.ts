/// <reference lib="webworker" />
// Trains off the main thread. Private scores stay in here until the reveal.
import { makeData } from "./data.ts";
import { honestGuesses, run, type Config } from "./model.ts";

export type Request =
  | { id: number; kind: "run"; cfg: Config }
  | { id: number; kind: "guess"; cfg: Config }
  | { id: number; kind: "reveal"; cfg: Config };

export type Reply =
  | { id: number; kind: "progress"; done: number }
  | { id: number; kind: "result"; value: number }
  | { id: number; kind: "guesses"; value: Float64Array };

const rows = makeData();
const privateScores = new Map<string, number>();
const post = (m: Reply) => self.postMessage(m);

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, kind, cfg } = e.data;
  const key = JSON.stringify(cfg);
  if (kind === "guess") {
    post({ id, kind: "guesses", value: honestGuesses(rows, cfg) });
    return;
  }
  if (kind === "reveal" && privateScores.has(key)) {
    post({ id, kind: "result", value: privateScores.get(key)! });
    return;
  }
  const r = run(rows, cfg, (done) => post({ id, kind: "progress", done }));
  privateScores.set(key, r.privateScore);
  post({ id, kind: "result", value: kind === "reveal" ? r.privateScore : r.publicScore });
};
