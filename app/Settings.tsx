"use client";
import { useState } from "react";
import { hoursText, SETTINGS_HOURS } from "../lib/game.ts";
import type { Config } from "../lib/model.ts";

type Knob = { key: "rate" | "trees" | "depth" | "subsample" | "minChild" | "l2" | "seeds"; name: string; note: string; min: number; max: number; step: number };
const KNOBS: Knob[] = [
  { key: "rate", name: "Learning rate", note: "How much each tree corrects", min: 0.01, max: 0.3, step: 0.01 },
  { key: "trees", name: "Trees", note: "How many corrections", min: 20, max: 400, step: 20 },
  { key: "depth", name: "Depth", note: "How detailed each tree gets", min: 1, max: 8, step: 1 },
  { key: "subsample", name: "Subsample", note: "Share of rows each tree sees", min: 0.4, max: 1, step: 0.05 },
  { key: "minChild", name: "Rows per leaf", note: "Fewer means more detail", min: 1, max: 60, step: 1 },
  { key: "l2", name: "L2 penalty", note: "Pulls leaves toward zero", min: 0, max: 40, step: 1 },
  { key: "seeds", name: "Copies to average", note: "Same model, different seeds", min: 1, max: 8, step: 1 },
];

export default function Settings({
  cfg,
  leans,
  disabled,
  onTrain,
}: {
  cfg: Config;
  leans: [string, number][];
  disabled: boolean;
  onTrain: (next: Config) => void;
}) {
  const [draft, setDraft] = useState(cfg);
  const next = { ...cfg, ...Object.fromEntries(KNOBS.map((k) => [k.key, draft[k.key]])), earlyStop: draft.earlyStop };
  const same = KNOBS.every((k) => draft[k.key] === cfg[k.key]) && draft.earlyStop === cfg.earlyStop;
  const top = leans.slice(0, 9);
  return (
    <div>
      <div className="knobs">
        {KNOBS.map((k) => (
          <label key={k.key}>
            <span>
              <b>{k.name}</b> <small>{k.note}</small>
            </span>
            <input
              type="range"
              min={k.min}
              max={k.max}
              step={k.step}
              value={draft[k.key]}
              onChange={(e) => setDraft({ ...draft, [k.key]: Number(e.target.value) })}
            />
            <output className={draft[k.key] !== cfg[k.key] ? "changed" : ""}>{draft[k.key]}</output>
          </label>
        ))}
        <label className="check">
          <input type="checkbox" checked={draft.earlyStop} onChange={(e) => setDraft({ ...draft, earlyStop: e.target.checked })} />
          <b>Early stopping</b> <small>Stop when held-out loss hasn’t improved for 20 trees</small>
        </label>
      </div>
      <div className="row">
        <button className="go" disabled={disabled || same} onClick={() => onTrain(next)}>
          <span>Train with these settings</span>
          <span className="cost">{hoursText(SETTINGS_HOURS)}</span>
        </button>
        {!same && (
          <button className="plain" onClick={() => setDraft(cfg)}>
            Undo changes
          </button>
        )}
      </div>
      {top.length > 0 && (
        <>
          <h3>What the trees lean on</h3>
          <ul className="leans">
            {top.map(([name, share]) => (
              <li key={name}>
                <span>{name}</span>
                <i style={{ width: `${(share / top[0][1]) * 100}%` }} />
                <span className="n">{Math.round(share * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
