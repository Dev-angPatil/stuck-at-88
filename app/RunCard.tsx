"use client";
import { useEffect, useState } from "react";
import { CALLS, fmt, fmtDelta, levelOf, type Call } from "../lib/game.ts";
import type { CurvePoint } from "../lib/model.ts";

export type Run = {
  id: number;
  name: string;
  code: string;
  reply?: string;
  call?: Call;
  offline?: boolean;
  progress: number;
  curve: CurvePoint[];
  /** Missing while it trains. */
  result?: { score: number; delta: number; cv: number; spread: number; kept: boolean; pattern?: string };
};

const POINT_MS = 36;
export const playTime = (points: number) => 500 + points * POINT_MS;

function Curve({ run }: { run: Run }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setInterval(() => setShown((n) => (still ? 999 : n + 1)), POINT_MS);
    return () => clearInterval(t);
  }, [run.id]);

  const pts = run.curve.slice(0, shown);
  const W = 240;
  const H = 104;
  const last = pts[pts.length - 1];
  const max = Math.max(60, ...run.curve.map((p) => p.step));
  const y = (v: number) => H - 3 - ((Math.max(0.7, v) - 0.7) / 0.3) * (H - 6);
  const path = (k: "train" | "valid") => pts.map((p) => `${(p.step / max) * W},${y(p[k])}`).join(" ");
  if (!run.curve.length && run.result)
    return <p className="nocurve">No learning curve. This model doesn’t learn tree by tree.</p>;
  return (
    <figure className="curve">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={last ? `Learning curve. Training ${last.train.toFixed(3)}, validation ${last.valid.toFixed(3)}.` : "Learning curve"}
      >
        <line x1={0} x2={W} y1={y(0.91)} y2={y(0.91)} className="goal" />
        <polyline points={path("train")} className="train" />
        <polyline points={path("valid")} className="valid" />
      </svg>
      <figcaption>
        <span>
          <i className="train" /> Training {last ? last.train.toFixed(3) : ""}
        </span>
        <span>
          <i className="valid" /> Validation {last ? last.valid.toFixed(3) : ""}
        </span>
      </figcaption>
    </figure>
  );
}

export default function RunCard({ run }: { run: Run }) {
  const r = run.result;
  const level = r && levelOf(r.delta);
  const right = r && run.call === level;
  return (
    <article className={r?.pattern ? "run found" : "run"} aria-live="polite">
      <div className="what">
        <h2>{r?.pattern ? `Pattern found: ${r.pattern.toLowerCase()}` : run.name}</h2>
        {run.reply && !r?.pattern && <p className="quiet">{run.reply}</p>}
        <pre>{run.code}</pre>
        {r ? (
          <>
            <p className="score">
              <strong className={r.kept ? "" : "down"}>{fmtDelta(r.delta)}</strong>
              <span>
                Public {fmt(r.score)}
                <br />
                Cross-validation {r.cv.toFixed(4)} ± {r.spread.toFixed(4)}
              </span>
            </p>
            <p>
              {run.call &&
                (right
                  ? "You called it. One hour back. "
                  : `You called “${CALLS.find((c) => c.id === run.call)!.label.toLowerCase()}”. `)}
              {r.delta < 0 && "You slipped. Your last best model held the rope."}
              {r.delta === 0 && "Exactly the same score, so that changed nothing."}
              {r.kept && level === "none" && "Barely moved. That may just be noise."}
            </p>
          </>
        ) : (
          <div className="bar-track" role="progressbar" aria-label="Training" aria-valuenow={Math.round(run.progress * 100)}>
            <i style={{ transform: `scaleX(${run.progress})` }} />
          </div>
        )}
        {run.offline && <p className="offline">The AI is offline, so a keyword matcher read this. It understands less.</p>}
      </div>
      <Curve run={run} />
    </article>
  );
}
