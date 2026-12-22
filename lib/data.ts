// The competition: predict which food orders arrive late.
// Everything the model struggles with is planted here, and nowhere else.

export type Row = {
  id: number;
  day: number; // 1..84, no weekday column on purpose
  hour: number; // 11..23
  area: string;
  rider: string;
  distance: number; // km
  prep: number; // minutes the kitchen needs
  promised: number; // minutes promised to the customer
  items: number;
  rain: number; // mm
  late: 0 | 1;
};

export type Split = "train" | "public" | "private";

export const DAYS = 84;
export const N_TRAIN = 3000;
export const N_PUBLIC = 900;
export const N_PRIVATE = 2100;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AREAS: [string, number][] = [
  ["Old Town", 1.5],
  ["Riverside", 0.5],
  ["Station Road", 1.0],
  ["Hill View", 0.2],
  ["Tech Park", -0.8],
  ["Lakeside", -0.5],
  ["Market", 0.8],
  ["University", -1.3],
];

/** Strengths of each effect. Tuned with `npm run check:plateau`. */
export const STRENGTH = {
  weekend: 2.1,
  load: 0.27,
  squeeze: 3.5,
  everyday: 2, // area, dinner rush, rider skill, rain: what easy moves can find
  bias: -1.6,
};

export function makeData(seed = 88, k = STRENGTH) {
  const r = rng(seed);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const riders = Array.from({ length: 30 }, (_, i) => ({
    name: `R-${String(i + 1).padStart(2, "0")}`,
    skill: gauss() * 0.7,
  }));
  const n = N_TRAIN + N_PUBLIC + N_PRIVATE;

  // Each day a few riders get swamped. No column says so.
  const swamped = Array.from({ length: DAYS + 1 }, () => {
    const s = new Set<number>();
    while (s.size < 3) s.add(Math.floor(r() * riders.length));
    return [...s];
  });

  const draft = Array.from({ length: n }, (_, id) => {
    const day = 1 + Math.floor(r() * DAYS);
    const rider =
      r() < 0.34
        ? swamped[day][Math.floor(r() * 3)]
        : Math.floor(r() * riders.length);
    const [area, areaEffect] = AREAS[Math.floor(r() * AREAS.length)];
    const distance = Math.round((0.8 + 9 * Math.pow(r(), 1.3)) * 10) / 10;
    const prep = Math.round(8 + 22 * r());
    // The app promises a time from prep and distance, but gets it wrong by a lot.
    const promised = Math.max(10, Math.round(prep + 3 * distance + 4 + 9 * gauss()));
    const rain = r() < 0.65 ? 0 : Math.round(r() * r() * 300) / 10;
    return {
      id,
      day,
      hour: 11 + Math.floor(r() * 13),
      area,
      areaEffect,
      riderIx: rider,
      distance,
      prep,
      promised,
      items: 1 + Math.floor(r() * 6),
      rain,
    };
  });

  const load = new Map<string, number>();
  for (const d of draft) {
    const key = `${d.riderIx}|${d.day}`;
    load.set(key, (load.get(key) ?? 0) + 1);
  }

  const rows: Row[] = draft.map((d) => {
    const weekend = d.day % 7 === 6 || d.day % 7 === 0 ? 1 : 0;
    const orders = load.get(`${d.riderIx}|${d.day}`)!;
    const squeeze = d.prep + 3 * d.distance - d.promised;
    const peak = Math.exp(-(((d.hour - 20) / 1.7) ** 2)) * 2.2;
    const z =
      k.bias +
      k.squeeze * (squeeze > 0 ? 0.67 : -0.33) +
      k.weekend * (weekend - 2 / 7) +
      k.load * (Math.min(orders, 9) - 4) +
      k.everyday * (peak + d.areaEffect + riders[d.riderIx].skill + 0.09 * d.rain);
    const late = r() < 1 / (1 + Math.exp(-z)) ? 1 : 0;
    return {
      id: d.id,
      day: d.day,
      hour: d.hour,
      area: d.area,
      rider: riders[d.riderIx].name,
      distance: d.distance,
      prep: d.prep,
      promised: d.promised,
      items: d.items,
      rain: d.rain,
      late,
    };
  });

  return rows;
}

export const splitOf = (i: number): Split =>
  i < N_TRAIN ? "train" : i < N_TRAIN + N_PUBLIC ? "public" : "private";
