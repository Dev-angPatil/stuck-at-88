"use client";
import { useMemo, useRef, useState } from "react";
import { makeData, N_TRAIN } from "../lib/data.ts";
import { DECK, type Card } from "../lib/deck.ts";
import {
  CALLS, fmt, fmtDelta, HINT_HOURS, HOURS, hoursText, IDEA_HOURS, levelOf, nextHint, PAST_WALL, PATTERNS, rankOf, RUSH,
  SETTINGS_HOURS, TARGET, TEAMS, WALL_AT, type Call,
} from "../lib/game.ts";
import { applyIdea, configKey, MIN_ROWS, rowsKept, START, type Config } from "../lib/model.ts";
import { describe, isFeature, toCode, type Idea } from "../lib/ops.ts";
import { currentOf, type TheoryResponse } from "../lib/theory.ts";
import Errors from "./Errors.tsx";
import Mountain, { SLIP_MS, TUMBLE_MS } from "./Mountain.tsx";
import RunCard, { playTime, type Run } from "./RunCard.tsx";
import Settings from "./Settings.tsx";
import { useTrainer } from "./useTrainer.ts";

type Entry = {
  kind: "rush" | "model" | "data";
  name: string;
  score: number;
  cv: number;
  delta: number;
  kept: boolean;
  hours: number;
  call?: Call;
};
type Ending = { publicScore: number; privateScore: number; cv: number };
type View = "mistakes" | "settings" | "forum" | "notebook";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shuffle = <T,>(a: readonly T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

export default function Game() {
  const rows = useMemo(() => makeData(), []);
  const late = useMemo(() => rows.slice(0, N_TRAIN).map((r) => r.late as number), [rows]);
  const { train, reveal } = useTrainer(late);

  const [cfg, setCfg] = useState<Config>(START);
  const [best, setBest] = useState(0.5);
  const [bestCv, setBestCv] = useState(0.5);
  const [heading, setHeading] = useState(0.5);
  const [used, setUsed] = useState(0);
  const [stage, setStage] = useState(0);
  const [log, setLog] = useState<Entry[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [guesses, setGuesses] = useState<Float64Array | null>(null);
  const [leans, setLeans] = useState<[string, number][]>([]);
  const [view, setView] = useState<View>("mistakes");
  const [text, setText] = useState("");
  const [card, setCard] = useState<Card | null>(null);
  const [evidence, setEvidence] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [deck, setDeck] = useState<Card[]>(DECK.slice());
  const [hints, setHints] = useState<string[]>([]);
  const [ending, setEnding] = useState<Ending | null>(null);
  const [final, setFinal] = useState(false);
  const runs = useRef(0);
  /** Every setup trained so far and its score. Training is repeatable, so nobody should pay twice. */
  const tried = useRef(new Map<string, number>());
  const box = useRef<HTMLTextAreaElement>(null);
  const desk = useRef<HTMLDivElement>(null);

  const atWall = stage >= RUSH.length;
  const left = HOURS - used;

  async function attempt(a: {
    kind: Entry["kind"];
    name: string;
    code: string;
    trial: Config;
    hours: number;
    call?: Call;
    reply?: string;
    offline?: boolean;
  }) {
    setBusy(true);
    const id = ++runs.current;
    let points = 0;
    const patch = (f: (r: Run) => Partial<Run>) => setRun((r) => (r?.id === id ? { ...r, ...f(r) } : r));
    setRun({ id, name: a.name, code: a.code, reply: a.reply, call: a.call, offline: a.offline, progress: 0, curve: [] });
    // Small screens scroll as one page, so bring the result into view.
    desk.current?.scrollTo({ top: 0, behavior: "smooth" });
    const began = performance.now();
    let out;
    try {
      out = await train(
        a.trial,
        (progress) => patch(() => ({ progress })),
        (p) => {
          points++;
          patch((r) => ({ curve: [...r.curve, p] }));
        },
      );
    } catch {
      setNote("Training stopped unexpectedly. Try that again. No hours spent.");
      setRun(null);
      setBusy(false);
      return false;
    }
    // Let the curve finish drawing, then hold for a beat before the score lands.
    await wait(Math.max(0, playTime(points) - (performance.now() - began)) + 350);
    tried.current.set(configKey(a.trial), out.score);
    const delta = out.score - best;
    const kept = delta > 0;
    const hours = a.hours - (a.call && a.call === levelOf(delta) ? 1 : 0);
    const before = PATTERNS.filter((p) => cfg.ops.some(p.found));
    const pattern =
      kept ? PATTERNS.find((p) => a.trial.ops.some(p.found) && !before.includes(p))?.name : undefined;
    patch(() => ({ progress: 1, result: { score: out.score, delta, cv: out.cv, spread: out.spread, kept, pattern } }));
    setUsed((h) => h + hours);
    setHeading(out.score);
    setLog((l) => [{ kind: a.kind, name: a.name, score: out.score, cv: out.cv, delta, kept, hours, call: a.call }, ...l]);
    if (kept) {
      setBest(out.score);
      setBestCv(out.cv);
      setCfg(a.trial);
      setGuesses(out.guesses);
      setLeans(out.leans);
    } else if (delta < 0) {
      await wait(SLIP_MS);
      setHeading(best);
    }
    setBusy(false);
    if (left - hours < SETTINGS_HOURS) finish(kept ? a.trial : cfg, kept ? out.score : best, kept ? out.cv : bestCv);
    return true;
  }

  async function rush() {
    const m = RUSH[stage];
    if (await attempt({ kind: "rush", name: m.name, code: m.code, trial: m.next(cfg), hours: m.hours })) setStage((s) => s + 1);
  }

  /** Turn an idea down before it costs anything. */
  function refuse(why: string) {
    setNote(`${why} No hours spent.`);
    setBusy(false);
  }
  const triedText = (trial: Config) => {
    const score = tried.current.get(configKey(trial));
    return score === undefined ? undefined : `You already trained exactly that, and it scored ${fmt(score)}.`;
  };

  function trySettings(next: Config) {
    const again = triedText(next);
    if (again) return refuse(again);
    setNote("");
    attempt({ kind: "model", name: "New settings", code: settingsCode(next), trial: next, hours: SETTINGS_HOURS });
  }

  async function runIdea(call: Call) {
    const said = text.trim();
    if (busy || said.length < 3 || left < IDEA_HOURS) return;
    setNote("");
    setBusy(true);
    let idea: Idea;
    let reply: string | undefined;
    let offline = false;
    if (card) idea = card.idea;
    else {
      setNote("Reading your idea…");
      try {
        const res = await fetch("/api/theory", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ theory: said, evidence, current: currentOf(cfg) }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const reading: TheoryResponse = await res.json();
        offline = reading.readBy === "offline";
        if (!reading.testable || !reading.experiment) {
          setNote(`${reading.reply} No hours spent.${offline ? " (The AI is offline, so a keyword matcher read this.)" : ""}`);
          setBusy(false);
          return;
        }
        idea = reading.experiment;
        reply = reading.reply;
      } catch {
        setNote("Your idea didn’t reach the server. Check your connection and run it again. No hours spent.");
        setBusy(false);
        return;
      }
    }
    const name = describe(idea);
    const trial = applyIdea(cfg, idea);
    const dup = isFeature(idea) ? cfg.ops.some((o) => describe(o) === name) : configKey(trial) === configKey(cfg);
    if (dup) return refuse(`Your model already has that: ${name}.`);
    if (idea.op === "keep_rows") {
      const n = rowsKept(rows, trial);
      if (n < MIN_ROWS) return refuse(`Only ${n} training orders fit that, and a model needs at least ${MIN_ROWS}.`);
      if (n === rowsKept(rows, cfg)) return refuse("Every order you train on already fits that, so nothing would change.");
    }
    const again = triedText(trial);
    if (again) return refuse(again);
    setNote("");
    if (card) setDeck((d) => d.filter((c) => c.id !== card.id));
    setText("");
    setCard(null);
    setEvidence([]);
    await attempt({
      kind: isFeature(idea) ? "data" : "model",
      name: name[0].toUpperCase() + name.slice(1),
      code: toCode(idea),
      trial,
      hours: IDEA_HOURS,
      call,
      reply,
      offline,
    });
  }

  function takeCard(c: Card) {
    setCard(c);
    setText(c.says);
    setNote("");
    box.current?.focus({ preventScroll: true });
  }

  function askHint() {
    const h = nextHint(cfg.ops, hints);
    if (!h) return;
    setHints((l) => [h, ...l]);
    setUsed((u) => u + HINT_HOURS);
    if (left - HINT_HOURS < SETTINGS_HOURS) finish(cfg, best, bestCv);
  }

  async function finish(finalCfg: Config, publicScore: number, cv: number) {
    setBusy(true);
    setNote("Opening the private leaderboard…");
    const [privateScore] = await Promise.all([reveal(finalCfg), wait(1500)]);
    setFinal(true);
    setHeading(privateScore);
    if (privateScore < publicScore) await wait(TUMBLE_MS);
    setEnding({ publicScore, privateScore, cv });
    setNote("");
    setBusy(false);
  }

  function restart() {
    tried.current.clear();
    setCfg(START);
    setBest(0.5);
    setBestCv(0.5);
    setHeading(0.5);
    setUsed(0);
    setStage(0);
    setLog([]);
    setRun(null);
    setGuesses(null);
    setLeans([]);
    setView("mistakes");
    setText("");
    setCard(null);
    setEvidence([]);
    setNote("");
    setDeck(shuffle(DECK));
    setHints([]);
    setEnding(null);
    setFinal(false);
  }

  const shownScore = ending ? ending.privateScore : best;
  const ready = !busy && text.trim().length >= 3 && left >= IDEA_HOURS;
  return (
    <main className={atWall && !ending ? "game wall" : "game"}>
      <section className="scene" aria-label="Your climb">
        <Mountain
          best={shownScore}
          heading={heading}
          attempts={log.filter((l) => l.score > WALL_AT).map((l) => l.score)}
          hoursUsed={used}
          reaching={atWall && run !== null && !run.result}
          final={final}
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

      {ending ? (
        <div className="desk open">
          <End ending={ending} log={log} hints={hints.length} ops={cfg.ops} onRestart={restart} />
        </div>
      ) : !atWall ? (
        <div className="desk open">
          <div className="rush">
            <h1>Stuck at 0.88</h1>
            {run ? (
              <RunCard run={run} />
            ) : (
              <p className="lede">
                Every Kaggle competition goes the same way for me. I fly to 0.88, then spend days on the next 0.03. You
                have 48 hours to do better: predict which food orders arrive late, and reach the top 5 at 0.91.
              </p>
            )}
            <button className="go" disabled={busy} onClick={rush}>
              <span>{RUSH[stage].name}</span>
              <span className="cost">{hoursText(RUSH[stage].hours)}</span>
            </button>
            <p className="quiet">{RUSH[stage].note}.</p>
            {!run && (
              <p className="facts">3,000 orders to learn from, 3,000 hidden ones to be scored on. Metric: AUC, where 0.5 is guessing.</p>
            )}
            {note && <p className="note">{note}</p>}
          </div>
        </div>
      ) : (
        <div className="desk split" ref={desk}>
          <header>
            {run && <RunCard run={run} />}
            <nav className="views" aria-label="Ways to improve">
              {(
                [
                  ["mistakes", "Study its mistakes"],
                  ["settings", "Tune the model"],
                  ["forum", "Ask the forum"],
                  ["notebook", "Notebook"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => setView(id)}>
                  {label}
                </button>
              ))}
            </nav>
          </header>

          <div className="body" key={view}>
            {view === "mistakes" && (
              <Errors
                rows={rows}
                guesses={guesses}
                onPin={(e) => {
                  setEvidence((l) => (l.includes(e) ? l : [...l.slice(-1), e]));
                  setCard(null);
                  box.current?.focus({ preventScroll: true });
                }}
              />
            )}
            {view === "settings" && (
              <Settings
                key={JSON.stringify(cfg)}
                cfg={cfg}
                leans={leans}
                disabled={busy || left < SETTINGS_HOURS}
                onTrain={trySettings}
              />
            )}
            {view === "forum" && (
              <div>
                <p className="quiet">Everyone has a trick that works every time. Pick one and call how much it helps you.</p>
                <ul className="deck">
                  {deck.slice(0, 5).map((c) => (
                    <li key={c.id}>
                      <button aria-pressed={card?.id === c.id} disabled={busy} onClick={() => takeCard(c)}>
                        <small>{c.who}</small>
                        {c.says}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="row">
                  {deck.length > 5 && (
                    <button className="plain" onClick={() => setDeck((d) => [...d.slice(5), ...d.slice(0, 5)])}>
                      Show other ideas
                    </button>
                  )}
                  {nextHint(cfg.ops, hints) ? (
                    <button className="plain" disabled={busy || left < HINT_HOURS} onClick={askHint}>
                      Ask someone in the top 5 for a hint <span className="cost">{hoursText(HINT_HOURS)}</span>
                    </button>
                  ) : (
                    <p className="quiet">The top 5 have no more hints for you.</p>
                  )}
                </div>
                {hints.map((h) => (
                  <blockquote key={h}>{h}</blockquote>
                ))}
              </div>
            )}
            {view === "notebook" && (
              <div>
                <table className="log">
                  <thead>
                    <tr>
                      <th>Attempt</th>
                      <th className="n">CV</th>
                      <th className="n">Public</th>
                      <th className="n">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {log.map((l, i) => (
                      <tr key={log.length - i} className={l.kept ? "kept" : ""}>
                        <td>{l.name}</td>
                        <td className="n">{l.cv.toFixed(4)}</td>
                        <td className="n">{fmt(l.score)}</td>
                        <td className="n">{fmtDelta(l.delta)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button className="plain" disabled={busy} onClick={() => finish(cfg, best, bestCv)}>
                  Stop here and see the private leaderboard
                </button>
              </div>
            )}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
            }}
          >
            <div className="ask">
              <label htmlFor="idea">What is the model missing?</label>
              <p className="patterns" title={PATTERNS.map((p) => (cfg.ops.some(p.found) ? p.name : "Still hidden")).join(", ")}>
                <span className="word">Patterns found</span>
                {PATTERNS.map((p, i) => (
                  <i key={i} className={cfg.ops.some(p.found) ? "found" : ""} />
                ))}
                <span className="sr">{PATTERNS.filter((p) => cfg.ops.some(p.found)).length} of 3 patterns found</span>
              </p>
            </div>
            {evidence.length > 0 && (
              <ul className="pins">
                {evidence.map((e) => (
                  <li key={e}>
                    {e}
                    <button type="button" aria-label={`Unpin ${e}`} onClick={() => setEvidence((l) => l.filter((x) => x !== e))}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <textarea
              id="idea"
              ref={box}
              rows={2}
              maxLength={300}
              value={text}
              placeholder="Orders run late when… Or any trick you know: blend a neural net, log the distance, drop a column"
              onChange={(e) => {
                setText(e.target.value);
                setCard(null);
              }}
            />
            <div className="calls" role="group" aria-label="Call how much it will help, and run it">
              <span>
                {left < IDEA_HOURS
                  ? "Not enough time for another idea. Train new settings, or stop from the notebook."
                  : text.trim().length >= 3
                    ? "How much will it help? Your call runs it."
                    : `Each idea takes ${hoursText(IDEA_HOURS)}. Call it right and get one back.`}
              </span>
              {CALLS.map((c) => (
                <button key={c.id} type="button" disabled={!ready} onClick={() => runIdea(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
            {note && (
              <p className="note" role="status">
                {note}
              </p>
            )}
          </form>
        </div>
      )}
    </main>
  );
}

const isDay = (used: number) => {
  const h = (6 + used) % 24;
  return h >= 7 && h < 17.5;
};

const settingsCode = (c: Config) =>
  [
    `model = LGBMClassifier(learning_rate=${c.rate}, n_estimators=${c.trees}, max_depth=${c.depth},\n  subsample=${c.subsample}, min_child_samples=${c.minChild}, reg_lambda=${c.l2})`,
    c.earlyStop && toCode({ op: "early_stopping" }),
    c.seeds > 1 && toCode({ op: "average_seeds", copies: c.seeds }),
  ]
    .filter(Boolean)
    .join("\n");

function End({
  ending,
  log,
  hints,
  ops,
  onRestart,
}: {
  ending: Ending;
  log: Entry[];
  hints: number;
  ops: Config["ops"];
  onRestart: () => void;
}) {
  const { publicScore, privateScore, cv } = ending;
  const won = privateScore >= TARGET;
  const fell = !won && publicScore >= TARGET;
  const past = !won && !fell && privateScore >= PAST_WALL;
  const total = (kind: Entry["kind"]) => {
    const of = log.filter((l) => l.kind === kind);
    return { hours: of.reduce((s, l) => s + l.hours, 0), gain: of.filter((l) => l.kept).reduce((s, l) => s + l.delta, 0) };
  };
  const model = total("model");
  const data = total("data");
  const called = log.filter((l) => l.call);
  const right = called.filter((l) => l.call === levelOf(l.delta)).length;
  const found = PATTERNS.filter((p) => ops.some(p.found)).length;
  const slips = log.filter((l) => l.delta < 0).length;
  return (
    <div className="end">
      <h1>{won ? "You broke through" : fell ? "You fell off the top 5" : past ? "Past 0.88, short of the top 5" : "Stuck at 0.88"}</h1>
      <p className="lede">
        {won
          ? `The private leaderboard agrees: ${fmt(privateScore)}, rank ${rankOf(privateScore)}.`
          : fell
            ? `You had ${fmt(publicScore)} in public. On data nobody had seen, it was ${fmt(privateScore)}, rank ${rankOf(privateScore)}. Your cross-validation had said ${cv.toFixed(4)} all along.`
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
            <td>Settings, blends and training tricks</td>
            <td className="n">{model.hours}</td>
            <td className="n">{fmtDelta(model.gain)}</td>
          </tr>
          <tr>
            <td>New columns from ideas about the data</td>
            <td className="n">{data.hours}</td>
            <td className="n">{fmtDelta(data.gain)}</td>
          </tr>
          {hints > 0 && (
            <tr>
              <td>Hints</td>
              <td className="n">{hints * HINT_HOURS}</td>
              <td className="n">Ideas only</td>
            </tr>
          )}
        </tbody>
      </table>
      <p>
        You found {found} of 3 hidden patterns.
        {called.length > 0 && ` You called ${right} of ${called.length} ideas right.`}
        {slips > 0 && ` You slipped ${slips === 1 ? "once" : `${slips} times`}.`}{" "}
        {won
          ? "Next time you’re stuck in a real competition, plot your errors by every column before you tune anything."
          : fell
            ? "The public score is a small sample. When it disagrees with cross-validation, believe cross-validation."
            : past && found < PATTERNS.length
              ? `Ideas about the data got you past the wall. ${PATTERNS.length - found === 1 ? "One more pattern was" : "More patterns were"} waiting in its mistakes.`
              : "The model wasn’t too small. It was missing something you could see in its mistakes."}
      </p>
      <button className="go" onClick={onRestart}>
        <span>Climb again</span>
      </button>
    </div>
  );
}
