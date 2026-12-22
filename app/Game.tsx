"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { makeData } from "../lib/data.ts";
import {
  applyMove,
  fmt,
  fmtDelta,
  forumPost,
  FORUM_HOURS,
  GRIND,
  HOURS,
  hoursText,
  rankOf,
  RUSH,
  TARGET,
  TEAMS,
  THEORY_HOURS,
  WALL_AT,
  type Move,
} from "../lib/game.ts";
import { START, type Config } from "../lib/model.ts";
import { describeOp } from "../lib/ops.ts";
import type { TheoryResponse } from "../lib/theory.ts";
import type { Reply, Request } from "../lib/worker.ts";
import Errors from "./Errors.tsx";
import Mountain from "./Mountain.tsx";

type Entry = {
  kind: "rush" | "grind" | "theory";
  name: string;
  score: number;
  delta: number;
  kept: boolean;
  hours: number;
};

type Ending = { publicScore: number; privateScore: number };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function useTrainer() {
  const worker = useRef<Worker | null>(null);
  const waiting = useRef(new Map<number, (r: Reply) => void>());
  const next = useRef(1);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    const w = new Worker(new URL("../lib/worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (e.data.kind === "progress") return setProgress(e.data.done);
      waiting.current.get(e.data.id)?.(e.data);
      waiting.current.delete(e.data.id);
    };
    worker.current = w;
    return () => w.terminate();
  }, []);

  const ask = useCallback((kind: Request["kind"], cfg: Config) => {
    const id = next.current++;
    return new Promise<Reply>((resolve) => {
      waiting.current.set(id, resolve);
      worker.current!.postMessage({ id, kind, cfg } satisfies Request);
    });
  }, []);

  return { ask, progress, setProgress };
}

export default function Game() {
  const rows = useMemo(() => makeData(), []);
  const { ask, progress, setProgress } = useTrainer();

  const [cfg, setCfg] = useState<Config>(START);
  const [best, setBest] = useState(0.5);
  const [heading, setHeading] = useState(0.5);
  const [used, setUsed] = useState(0);
  const [log, setLog] = useState<Entry[]>([]);
  const [tries, setTries] = useState<Partial<Record<Move["id"], number>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [guesses, setGuesses] = useState<Float64Array | null>(null);
  const [theory, setTheory] = useState("");
  const [note, setNote] = useState<{ text: string; offline: boolean } | null>(null);
  const [posts, setPosts] = useState<string[]>([]);
  const [ending, setEnding] = useState<Ending | null>(null);
  const desk = useRef<HTMLDivElement>(null);

  const stage = RUSH.findIndex((m) => !tries[m.id]);
  const atWall = stage === -1;
  const left = HOURS - used;
  const last = log[0];

  async function attempt(kind: Entry["kind"], name: string, trial: Config, hours: number) {
    setBusy(name);
    setProgress(0);
    const [reply] = await Promise.all([ask("run", trial), wait(700)]);
    if (reply.kind !== "result") return;
    const score = reply.value;
    const kept = score > best;
    setProgress(null);
    setUsed((h) => h + hours);
    setHeading(score);
    setLog((l) => [{ kind, name, score, delta: score - best, kept, hours }, ...l]);
    if (kept) {
      setBest(score);
      setCfg(trial);
      if (kind !== "rush" || trial.encodeText)
        ask("guess", trial).then((g) => g.kind === "guesses" && setGuesses(g.value));
    } else {
      await wait(1300);
      setHeading(best);
    }
    setBusy(null);
    if (left - hours < THEORY_HOURS) finish(kept ? trial : cfg, kept ? score : best);
  }

  function play(move: Move) {
    const nth = tries[move.id] ?? 0;
    setTries((t) => ({ ...t, [move.id]: nth + 1 }));
    setNote(null);
    attempt(RUSH.includes(move) ? "rush" : "grind", move.name, applyMove(cfg, move.id, nth), move.hours);
  }

  async function testTheory(e: React.FormEvent) {
    e.preventDefault();
    const text = theory.trim();
    if (text.length < 3 || busy) return;
    setNote(null);
    setBusy("Reading your theory");
    try {
      const res = await fetch("/api/theory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ theory: text }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const reading: TheoryResponse = await res.json();
      const offline = reading.readBy === "offline";
      if (!reading.testable || !reading.experiment) {
        setNote({ text: `${reading.reply} No hours spent.`, offline });
        setBusy(null);
        return;
      }
      const op = reading.experiment;
      const built = describeOp(op);
      if (cfg.ops.some((o) => describeOp(o) === built)) {
        setNote({ text: `Your model already uses ${built}. No hours spent.`, offline });
        setBusy(null);
        return;
      }
      setNote({ text: `New column: ${built}.`, offline });
      setTheory("");
      await attempt("theory", `Theory: ${built}`, { ...cfg, ops: [...cfg.ops, op] }, THEORY_HOURS);
    } catch {
      setNote({ text: "Your theory didn’t reach the server. Check your connection and test it again. No hours spent.", offline: false });
      setBusy(null);
    }
  }

  function readForum() {
    const post = forumPost(cfg.ops, posts);
    setPosts((p) => (p.includes(post) ? p : [post, ...p]));
    setUsed((h) => h + FORUM_HOURS);
    if (left - FORUM_HOURS < THEORY_HOURS) finish(cfg, best);
  }

  async function finish(finalCfg: Config, publicScore: number) {
    setBusy("Opening the private leaderboard");
    const [reply] = await Promise.all([ask("reveal", finalCfg), wait(1600)]);
    if (reply.kind !== "result") return;
    setProgress(null);
    setHeading(reply.value);
    setEnding({ publicScore, privateScore: reply.value });
    setBusy(null);
    desk.current?.scrollTo({ top: 0 });
  }

  function restart() {
    setCfg(START);
    setBest(0.5);
    setHeading(0.5);
    setUsed(0);
    setLog([]);
    setTries({});
    setGuesses(null);
    setTheory("");
    setNote(null);
    setPosts([]);
    setEnding(null);
  }

  const shownScore = ending ? ending.privateScore : best;
  return (
    <main className="game">
      <section className="scene" aria-label="Your climb">
        <Mountain
          best={shownScore}
          heading={heading}
          attempts={log.filter((l) => l.score > WALL_AT).map((l) => l.score)}
          hoursUsed={used}
          zoomed={atWall && best > WALL_AT}
        />
        <dl className={isDay(used) ? "hud day" : "hud"}>
          <div>
            <dt>Rank</dt>
            <dd>
              {rankOf(shownScore).toLocaleString("en")} <small>of {TEAMS.toLocaleString("en")}</small>
            </dd>
          </div>
          <div>
            <dt>Time left</dt>
            <dd>
              {left} <small>{left === 1 ? "hour" : "hours"}</small>
            </dd>
          </div>
        </dl>
      </section>

      <div className="desk" ref={desk}>
        {ending ? (
          <End ending={ending} log={log} forum={posts.length} onRestart={restart} />
        ) : !atWall ? (
          <div className="rush">
            <h1>Stuck at 0.88</h1>
            <p className="lede">
              You have 48 hours to reach the top 5 of a machine learning competition. The task: predict which food
              orders will arrive late. The top 5 starts at 0.91.
            </p>
            <Last entry={last} />
            <button className="go" disabled={!!busy} onClick={() => play(RUSH[stage])}>
              <span>{RUSH[stage].name}</span>
              <span className="cost">{hoursText(RUSH[stage].hours)}</span>
            </button>
            <p className="quiet">{RUSH[stage].note}.</p>
            <Training busy={busy} progress={progress} />
          </div>
        ) : (
          <>
            <section>
              <h2>{best >= TARGET ? "You’re in the top 5, for now" : "Get to 0.91"}</h2>
              <Last entry={last} />
              <div className="moves">
                {GRIND.map((m) => (
                  <button key={m.id} disabled={!!busy || left < m.hours} onClick={() => play(m)}>
                    <span>
                      <b>{m.name}</b>
                      <small>{m.note}</small>
                    </span>
                    <span className="cost">{hoursText(m.hours)}</span>
                  </button>
                ))}
              </div>
              <Training busy={busy} progress={progress} />
            </section>

            <section>
              <h2>Where your model is wrong</h2>
              <Errors rows={rows} guesses={guesses} />
            </section>

            <section>
              <form onSubmit={testTheory}>
                <h2>
                  <label htmlFor="theory">What is the model missing?</label>
                </h2>
                <p className="quiet">
                  Say it in your own words. It gets built as a new column, and your model retrains with it. Day 1 is a
                  Monday.
                </p>
                <textarea
                  id="theory"
                  rows={3}
                  maxLength={300}
                  value={theory}
                  placeholder="I think orders run late when…"
                  onChange={(e) => setTheory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
                  }}
                />
                <div className="row">
                  <button className="go" disabled={!!busy || theory.trim().length < 3}>
                    <span>Test this theory</span>
                    <span className="cost">{hoursText(THEORY_HOURS)}</span>
                  </button>
                  <button type="button" className="plain" disabled={!!busy || left < FORUM_HOURS} onClick={readForum}>
                    Read the forum <span className="cost">{hoursText(FORUM_HOURS)}</span>
                  </button>
                </div>
              </form>
              <div aria-live="polite">
                {note && (
                  <p className="note">
                    {note.text}
                    {note.offline && (
                      <small>The AI is offline, so a simple keyword matcher read this. It understands less.</small>
                    )}
                  </p>
                )}
                {posts.map((p) => (
                  <blockquote key={p}>{p}</blockquote>
                ))}
              </div>
            </section>

            <section>
              <h2>Every attempt</h2>
              <ol className="log">
                {log.map((l, i) => (
                  <li key={log.length - i} className={l.kept ? "kept" : ""}>
                    <span>{l.name}</span>
                    <span className="n">{fmt(l.score)}</span>
                    <span className="n">{fmtDelta(l.delta)}</span>
                  </li>
                ))}
              </ol>
              <button className="plain" disabled={!!busy} onClick={() => finish(cfg, best)}>
                Stop here and see the private leaderboard
              </button>
            </section>
          </>
        )}
      </div>
    </main>
  );
}

const isDay = (used: number) => {
  const h = (6 + used) % 24;
  return h >= 7 && h < 17.5;
};

function Last({ entry }: { entry?: Entry }) {
  if (!entry) return null;
  return (
    <p className="last" aria-live="polite">
      <strong className={entry.kept ? "up" : "down"}>{fmtDelta(entry.delta)}</strong>
      <span>
        {entry.name}. {hoursText(entry.hours)}.{entry.kept ? "" : " Not better, so you went back."}
      </span>
    </p>
  );
}

function Training({ busy, progress }: { busy: string | null; progress: number | null }) {
  return (
    <div className="training" role="status">
      {busy && (
        <>
          <span>{progress === null ? `${busy}…` : `Training: ${busy.toLowerCase()}`}</span>
          <i style={{ transform: `scaleX(${progress ?? 0})` }} />
        </>
      )}
    </div>
  );
}

function End({
  ending,
  log,
  forum,
  onRestart,
}: {
  ending: Ending;
  log: Entry[];
  forum: number;
  onRestart: () => void;
}) {
  const { publicScore, privateScore } = ending;
  const won = privateScore >= TARGET;
  const fell = !won && publicScore >= TARGET;
  const total = (kind: Entry["kind"]) => {
    const of = log.filter((l) => l.kind === kind);
    return {
      hours: of.reduce((s, l) => s + l.hours, 0),
      gain: of.filter((l) => l.kept).reduce((s, l) => s + l.delta, 0),
      n: of.length,
    };
  };
  const grind = total("grind");
  const theory = total("theory");
  return (
    <div className="end">
      <h1>{won ? "You broke through" : fell ? "You fell off the top 5" : "Stuck at 0.88"}</h1>
      <p className="lede">
        {won
          ? `The private leaderboard agrees: ${fmt(privateScore)}, rank ${rankOf(privateScore)}.`
          : fell
            ? `You had ${fmt(publicScore)} in public. On data nobody had seen, it was ${fmt(privateScore)}, rank ${rankOf(privateScore)}.`
            : `The private leaderboard says ${fmt(privateScore)}, rank ${rankOf(privateScore).toLocaleString("en")}. The top 5 needed 0.91.`}
      </p>
      <h2>Where your hours went</h2>
      <table className="hours">
        <thead>
          <tr>
            <th>What you did</th>
            <th className="n">Hours</th>
            <th className="n">Score gained</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Tuning, blending, going bigger</td>
            <td className="n">{grind.hours}</td>
            <td className="n">{fmtDelta(grind.gain)}</td>
          </tr>
          <tr>
            <td>Testing theories about the errors</td>
            <td className="n">{theory.hours}</td>
            <td className="n">{fmtDelta(theory.gain)}</td>
          </tr>
          {forum > 0 && (
            <tr>
              <td>Reading the forum</td>
              <td className="n">{forum * FORUM_HOURS}</td>
              <td className="n">Ideas only</td>
            </tr>
          )}
        </tbody>
      </table>
      <p>
        {won
          ? "Next time you’re stuck in a real competition, do this first: plot your errors by every column before you tune anything."
          : "The model wasn’t too small. It was missing something you could see in its mistakes. Look at those before you tune."}
      </p>
      <button className="go" onClick={onRestart}>
        <span>Climb again</span>
      </button>
    </div>
  );
}
