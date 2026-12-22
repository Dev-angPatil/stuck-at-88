"use client";
import { useMemo, useState } from "react";
import type { Row } from "../lib/data.ts";

const TABS = ["hour", "day", "area", "rider", "distance", "prep", "promised", "rain"] as const;
type Tab = (typeof TABS)[number];
const TITLE: Record<Tab, string> = {
  hour: "Hour",
  day: "Day",
  area: "Area",
  rider: "Rider",
  distance: "Distance",
  prep: "Prep",
  promised: "Promised",
  rain: "Rain",
};
const UNIT: Partial<Record<Tab, string>> = { distance: " km", prep: " min", promised: " min", rain: " mm" };

type Bar = { label: string; value: number; n: number; rows: number[] };

function group(rows: Row[], miss: Float64Array, tab: Tab): Bar[] {
  const m = new Map<string | number, number[]>();
  const edges = ["distance", "prep", "promised", "rain"].includes(tab)
    ? (() => {
        const v = Array.from(miss, (_, i) => rows[i][tab] as number).sort((a, b) => a - b);
        const cut = Array.from({ length: 11 }, (_, k) => v[Math.floor(((k + 1) * v.length) / 12)]);
        return [...new Set(cut)];
      })()
    : null;
  for (let i = 0; i < miss.length; i++) {
    const v = rows[i][tab];
    const k = edges ? edges.filter((e) => (v as number) >= e).length : v;
    const list = m.get(k);
    if (list) list.push(i);
    else m.set(k, [i]);
  }
  return [...m.entries()]
    .sort((a, b) => (typeof a[0] === "number" ? a[0] - (b[0] as number) : String(a[0]).localeCompare(String(b[0]))))
    .map(([k, ix]) => {
      let label = String(k);
      if (edges) {
        const vs = ix.map((i) => rows[i][tab] as number);
        const lo = Math.min(...vs);
        const hi = Math.max(...vs);
        label = lo === hi ? `${lo}${UNIT[tab]}` : `${lo} to ${hi}${UNIT[tab]}`;
      } else if (tab === "hour") label = `${k}:00`;
      else if (tab === "day") label = `Day ${k}`;
      return { label, value: ix.reduce((s, i) => s + miss[i], 0) / ix.length, n: ix.length, rows: ix };
    });
}

export default function Errors({ rows, guesses }: { rows: Row[]; guesses: Float64Array | null }) {
  const [tab, setTab] = useState<Tab>("hour");
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const miss = useMemo(
    () => (guesses ? Float64Array.from(guesses, (g, i) => rows[i].late - g) : null),
    [rows, guesses],
  );
  const bars = useMemo(() => (miss ? group(rows, miss, tab) : []), [rows, miss, tab]);
  const table = useMemo(() => {
    if (!miss) return [];
    const pool = picked === null ? Array.from(miss, (_, i) => i) : (bars[picked]?.rows ?? []);
    const worst = [...pool].sort((a, b) => Math.abs(miss[b]) - Math.abs(miss[a])).slice(0, picked === null ? 6 : 12);
    return picked === null ? worst : worst.sort((a, b) => rows[a].rider.localeCompare(rows[b].rider));
  }, [miss, picked, bars, rows]);

  if (!miss || !guesses) return <p className="quiet">Working out where the model goes wrong…</p>;

  const W = 640;
  const H = 168;
  const mid = H / 2;
  const top = Math.max(0.25, ...bars.map((b) => Math.abs(b.value)));
  const step = W / bars.length;
  const gap = step > 6 ? 2 : 1;
  const focus = hover ?? picked;
  const said = focus !== null ? bars[focus] : null;

  return (
    <div>
      <div className="tabs" role="group" aria-label="Column to compare errors by">
        {TABS.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              setTab(t);
              setPicked(null);
              setHover(null);
            }}
          >
            {TITLE[t]}
          </button>
        ))}
      </div>

      <div className="chart">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="group"
          aria-label={`Average miss by ${TITLE[tab].toLowerCase()}`}
          onMouseLeave={() => setHover(null)}
        >
          {bars.map((b, i) => {
            const h = Math.max(1.5, (Math.abs(b.value) / top) * (mid - 6));
            const kind = Math.abs(b.value) < 0.05 ? "even" : b.value > 0 ? "late" : "early";
            return (
              <g
                key={b.label}
                className={focus === i ? "bar on" : "bar"}
                role="button"
                tabIndex={0}
                aria-label={`${b.label}: ${phrase(b)}`}
                aria-pressed={picked === i}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => setPicked(picked === i ? null : i)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPicked(picked === i ? null : i);
                  }
                }}
              >
                <rect className="hit" x={i * step} y={0} width={step} height={H} />
                <rect
                  className={kind}
                  x={i * step + gap / 2}
                  y={b.value > 0 ? mid - h : mid}
                  width={Math.max(1, step - gap)}
                  height={h}
                  rx={Math.min(2, step / 4)}
                />
              </g>
            );
          })}
          <line x1={0} x2={W} y1={mid} y2={mid} className="zero" />
        </svg>
        <div className="ends">
          <span>{bars[0]?.label}</span>
          <span>{bars[bars.length - 1]?.label}</span>
        </div>
      </div>
      <p className="readout" aria-live="polite">
        {said ? (
          <>
            <strong>{said.label}</strong> {phrase(said)}
          </>
        ) : (
          <span className="key">
            <i className="late" /> Later than the model expected
            <i className="early" /> Earlier than it expected
          </span>
        )}
      </p>

      <h3>{picked === null ? "Its worst guesses" : `Worst guesses for ${bars[picked].label}, by rider`}</h3>
      <div className="scroller" tabIndex={0} role="region" aria-label="Worst guesses">
        <table>
          <thead>
            <tr>
              <th>Rider</th>
              <th>Day</th>
              <th>Hour</th>
              <th>Area</th>
              <th className="n">Km</th>
              <th className="n">Prep</th>
              <th className="n">Promised</th>
              <th className="n">Said late</th>
              <th>Truth</th>
            </tr>
          </thead>
          <tbody>
            {table.map((i) => {
              const r = rows[i];
              return (
                <tr key={r.id}>
                  <td>{r.rider}</td>
                  <td>{r.day}</td>
                  <td>{r.hour}:00</td>
                  <td>{r.area}</td>
                  <td className="n">{r.distance.toFixed(1)}</td>
                  <td className="n">{r.prep}</td>
                  <td className="n">{r.promised}</td>
                  <td className="n">{Math.round(guesses[i] * 100)}%</td>
                  <td>
                    <i className={r.late ? "late" : "early"} /> {r.late ? "Late" : "On time"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function phrase(b: Bar) {
  const pts = Math.round(Math.abs(b.value) * 100);
  if (pts < 1) return `is about right across ${b.n} orders.`;
  return `ran late ${pts} points ${b.value > 0 ? "more" : "less"} often than the model expected, across ${b.n} orders.`;
}
