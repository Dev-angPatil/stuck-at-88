"use client";
import { useMemo, useState } from "react";
import type { Row } from "../lib/data.ts";

const TABS = ["hour", "day", "area", "rider", "distance", "prep", "promised", "items", "rain"] as const;
type Tab = (typeof TABS)[number];
const TITLE: Record<Tab, string> = {
  hour: "Hour", day: "Day", area: "Area", rider: "Rider", distance: "Distance",
  prep: "Prep", promised: "Promised", items: "Items", rain: "Rain",
};
const UNIT: Partial<Record<Tab, string>> = { distance: " km", prep: " min", promised: " min", rain: " mm" };

type Cell = { label: string; value: number; n: number; rows: number[]; x: number; y: number };

/** Sort a column into groups: its own values where there are few, equal-sized slices otherwise. */
function slice(rows: Row[], n: number, tab: Tab, parts: number) {
  const raw = Array.from({ length: n }, (_, i) => rows[i][tab]);
  const values = [...new Set(raw)];
  if (typeof raw[0] === "string" || values.length <= Math.max(parts, 13) || (tab === "day" && parts > 12)) {
    values.sort((a, b) => (typeof a === "number" ? a - (b as number) : String(a).localeCompare(String(b))));
    const at = new Map(values.map((v, i) => [v, i]));
    const name = (v: string | number) => (tab === "hour" ? `${v}:00` : tab === "day" ? `Day ${v}` : tab === "items" ? `${v} ${v === 1 ? "item" : "items"}` : `${v}${UNIT[tab] ?? ""}`);
    return { of: raw.map((v) => at.get(v)!), labels: values.map(name) };
  }
  const sorted = (raw as number[]).slice().sort((a, b) => a - b);
  const cuts = [...new Set(Array.from({ length: parts - 1 }, (_, k) => sorted[Math.floor(((k + 1) * n) / parts)]))]
    // Most orders have no rain, so the first cuts can all be the lowest value. Nothing sits below that.
    .filter((c) => c > sorted[0]);
  const of = (raw as number[]).map((v) => cuts.filter((c) => v >= c).length);
  const labels = Array.from({ length: cuts.length + 1 }, (_, g) => {
    const inside = (raw as number[]).filter((_, i) => of[i] === g);
    const lo = Math.min(...inside);
    const hi = Math.max(...inside);
    const head = tab === "day" ? "Days " : "";
    return lo === hi ? `${head}${lo}${UNIT[tab] ?? ""}` : `${head}${lo} to ${hi}${UNIT[tab] ?? ""}`;
  });
  return { of, labels };
}

/** Groups smaller than this are left blank. */
const FEW = 5;
/** A group with its column named, unless the label already says it. */
const named = (tab: Tab, label: string) => (tab === "day" || tab === "items" ? label : `${TITLE[tab]} ${label}`);

type Show = "miss" | "rate";
const phrase = (c: Cell, show: Show, average: number) => {
  if (c.n < FEW) return `only ${c.n} ${c.n === 1 ? "order" : "orders"}, too few to judge`;
  if (show === "rate") return `late ${Math.round((c.value + average) * 100)}% of the time, ${c.n} orders`;
  const pts = Math.round(Math.abs(c.value) * 100);
  return pts < 1 ? `about right, ${c.n} orders` : `ran late ${pts} points ${c.value > 0 ? "more" : "less"} often than expected, ${c.n} orders`;
};

const POLE = { late: [194, 37, 92], early: [11, 118, 176], even: [226, 232, 240] };
const shade = (v: number) => {
  const t = Math.min(1, Math.abs(v) / 0.3) ** 0.85;
  const to = v > 0 ? POLE.late : POLE.early;
  return `rgb(${POLE.even.map((c, i) => Math.round(c + (to[i] - c) * t)).join(",")})`;
};

export default function Errors({
  rows,
  guesses,
  onPin,
}: {
  rows: Row[];
  guesses: Float64Array | null;
  onPin: (evidence: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("hour");
  const [other, setOther] = useState<Tab | "">("");
  const [show, setShow] = useState<Show>("miss");
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const miss = useMemo(() => (guesses ? Float64Array.from(guesses, (g, i) => rows[i].late - g) : null), [rows, guesses]);
  const average = useMemo(() => (guesses ? guesses.reduce((s, _, i) => s + rows[i].late, 0) / guesses.length : 0), [rows, guesses]);
  const { cells, across, down } = useMemo(() => {
    if (!miss) return { cells: [] as Cell[], across: [] as string[], down: [] as string[] };
    const a = slice(rows, miss.length, tab, other ? 8 : tab === "day" ? 84 : 12);
    const b = other ? slice(rows, miss.length, other, 8) : { of: Array<number>(miss.length).fill(0), labels: [""] };
    const cells: Cell[] = [];
    for (let y = 0; y < b.labels.length; y++)
      for (let x = 0; x < a.labels.length; x++)
        cells.push({ label: b.labels[y] ? `${named(tab, a.labels[x])}, ${named(other as Tab, b.labels[y]).replace(/^./, (s) => s.toLowerCase())}` : a.labels[x], value: 0, n: 0, rows: [], x, y });
    for (let i = 0; i < miss.length; i++) {
      const c = cells[b.of[i] * a.labels.length + a.of[i]];
      c.value += show === "rate" ? rows[i].late - average : miss[i];
      c.rows.push(i);
    }
    for (const c of cells) {
      c.n = c.rows.length;
      c.value = c.n ? c.value / c.n : 0;
    }
    return { cells, across: a.labels, down: b.labels };
  }, [rows, miss, tab, other, show, average]);

  const table = useMemo(() => {
    if (!miss) return [];
    const pool = picked === null ? Array.from(miss, (_, i) => i) : (cells[picked]?.rows ?? []);
    const worst = [...pool].sort((a, b) => Math.abs(miss[b]) - Math.abs(miss[a])).slice(0, picked === null ? 6 : 12);
    return picked === null ? worst : worst.sort((a, b) => rows[a].rider.localeCompare(rows[b].rider));
  }, [miss, picked, cells, rows]);

  if (!miss || !guesses) return <p className="quiet">Working out where the model goes wrong…</p>;

  const clear = () => {
    setPicked(null);
    setHover(null);
  };
  const W = 640;
  const H = other ? Math.max(168, down.length * 24) : 150;
  const mid = H / 2;
  const top = Math.max(0.25, ...cells.map((c) => Math.abs(c.value)));
  const sx = W / across.length;
  const sy = H / down.length;
  const gap = sx > 6 ? 2 : 1;
  const focus = hover ?? picked;
  const said = focus !== null ? cells[focus] : null;

  return (
    <div>
      <p className="quiet">
        Look for shapes that shouldn’t be there. Click a group to read its orders. Day 1 is a Monday.
      </p>
      <div className="tabs" role="group" aria-label="Column to compare errors by">
        {TABS.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              setTab(t);
              if (other === t) setOther("");
              clear();
            }}
          >
            {TITLE[t]}
          </button>
        ))}
        <label className="against">
          against{" "}
          <select
            value={other}
            onChange={(e) => {
              // Two columns at once is about the data first, the model second.
              if (!other && e.target.value) setShow("rate");
              setOther(e.target.value as Tab | "");
              clear();
            }}
          >
            <option value="">nothing</option>
            {TABS.filter((t) => t !== tab).map((t) => (
              <option key={t} value={t}>
                {TITLE[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="against">
          showing{" "}
          <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
            <option value="miss">the model’s misses</option>
            <option value="rate">how often orders are late</option>
          </select>
        </label>
      </div>

      <div className={other ? "chart grid" : "chart"}>
        {other && (
          <div className="side">
            <span>{down[0]}</span>
            <b>{TITLE[other]}</b>
            <span>{down[down.length - 1]}</span>
          </div>
        )}
        <div className="plot">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ height: H }}
            preserveAspectRatio="none"
            role="group"
            aria-label={`${show === "miss" ? "Average miss" : "Share of late orders"} by ${TITLE[tab].toLowerCase()}${other ? ` and ${TITLE[other].toLowerCase()}` : ""}`}
            onMouseLeave={() => setHover(null)}
          >
            {cells.map((c, i) => {
              if (!c.n) return null;
              const h = Math.max(1.5, (Math.abs(c.value) / top) * (mid - 6));
              const kind = Math.abs(c.value) < 0.05 ? "even" : c.value > 0 ? "late" : "early";
              const x = c.x * sx;
              const y = c.y * sy;
              return (
                <g
                  key={i}
                  className={focus === i ? "bar on" : "bar"}
                  role="button"
                  tabIndex={0}
                  aria-label={`${c.label}: ${phrase(c, show, average)}`}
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
                  {other ? (
                    <>
                      <rect className="hit" x={x} y={y} width={sx} height={sy} />
                      {c.n >= FEW && <rect x={x + 1} y={y + 1} width={sx - 2} height={sy - 2} fill={shade(c.value)} className="cell" />}
                    </>
                  ) : (
                    <>
                      <rect className="hit" x={x} y={0} width={sx} height={H} />
                      <rect
                        className={kind}
                        x={x + gap / 2}
                        y={c.value > 0 ? mid - h : mid}
                        width={Math.max(1, sx - gap)}
                        height={h}
                        rx={Math.min(2, sx / 4)}
                      />
                    </>
                  )}
                </g>
              );
            })}
            {!other && <line x1={0} x2={W} y1={mid} y2={mid} className="zero" />}
          </svg>
          <div className="ends">
            <span>{across[0]}</span>
            {other && <b>{TITLE[tab]}</b>}
            <span>{across[across.length - 1]}</span>
          </div>
        </div>
      </div>
      <div className="readout">
        {said ? (
          <span>
            <strong>{said.label}</strong>: {phrase(said, show, average)}
          </span>
        ) : (
          <span className="key">
            <i className="late" /> {show === "miss" ? "Later than the model expected" : `Late more than the average ${Math.round(average * 100)}%`}
            <i className="early" /> {show === "miss" ? "Earlier than expected" : "Late less often"}
          </span>
        )}
        {picked !== null && (
          <button className="plain" onClick={() => onPin(`${cells[picked].label} ${phrase(cells[picked], show, average)}`)}>
            Pin as evidence
          </button>
        )}
      </div>

      <h3>{picked === null ? "Its worst guesses" : `Worst guesses for ${cells[picked].label}, by rider`}</h3>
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
