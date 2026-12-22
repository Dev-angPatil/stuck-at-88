// A plain keyword matcher, used only when no AI model is reachable.
// It understands far less than the AI does, and the screen says so.
import { NUMERIC, type Op } from "./ops.ts";
import type { Reading } from "./theory.ts";

const AREAS = ["Old Town", "Riverside", "Station Road", "Hill View", "Tech Park", "Lakeside", "Market", "University"];
const WORDS: Record<(typeof NUMERIC)[number], RegExp> = {
  day: /\bdays?\b/,
  hour: /\bhours?\b|\btime of day\b/,
  distance: /\bdistances?\b|\bfar\b|\bkm\b/,
  prep: /\bprep\b|\bkitchen\b|\bcook/,
  promised: /\bpromis/,
  items: /\bitems?\b|\bbig orders?\b/,
  rain: /\brain/,
};

const yes = (reply: string, experiment: Op): Reading => ({ testable: true, reply, experiment });

export function readOffline(text: string): Reading {
  const t = text.toLowerCase();
  const every = t.match(/every (\d+)/);
  if (every)
    return yes(`Testing whether days repeat every ${every[1]}.`, {
      op: "cycle",
      column: "day",
      period: Number(every[1]),
    });
  if (/week|saturday|sunday|friday|monday/.test(t))
    return yes("Testing whether days repeat on a weekly cycle.", { op: "cycle", column: "day", period: 7 });
  if (/promis|deadline|estimate/.test(t) && /distance|far|km|prep|kitchen|short|tight|unrealistic|impossible/.test(t))
    return yes("Testing how much time is needed against how much was promised.", {
      op: "combine",
      terms: [
        { column: "prep", weight: 1 },
        { column: "distance", weight: 3 },
        { column: "promised", weight: -1 },
      ],
    });
  if (/rider|driver|courier/.test(t) && /many|busy|load|overwork|swamp|too much|orders|same day|count|tired/.test(t))
    return yes("Testing how many orders each rider had that day.", { op: "count", by: ["rider", "day"] });
  const area = AREAS.filter((a) => t.includes(a.toLowerCase()));
  if (area.length)
    return yes(`Testing whether ${area.join(" and ")} behaves differently.`, {
      op: "is_one_of",
      column: "area",
      values: area,
    });
  const cols = NUMERIC.filter((c) => WORDS[c].test(t));
  if (cols.length >= 2)
    return yes(`Testing ${cols[0]} and ${cols[1]} together.`, { op: "product", a: cols[0], b: cols[1] });
  return {
    testable: false,
    reply: "Name the columns involved and what you think happens. For example, which orders run late, and what do they share?",
    experiment: null,
  };
}
