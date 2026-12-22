"use client";
import { useEffect, useRef } from "react";
import { HOURS, TARGET } from "../lib/game.ts";

type Props = {
  best: number;
  /** Where the climber is heading right now. Differs from best while an attempt plays out. */
  heading: number;
  attempts: number[];
  hoursUsed: number;
  zoomed: boolean;
};

type Pt = [number, number];
type RGB = [number, number, number];

// The mountain's profile is a learning curve: steep, then flat, then a wall.
const PROFILE: Pt[] = (() => {
  const pts: Pt[] = [];
  for (let i = 0; i <= 240; i++) {
    const t = i / 240;
    pts.push([0.62 * t, 0.5 + 0.38 * (1 - (1 - t) ** 2)]);
  }
  for (let i = 1; i <= 20; i++) pts.push([0.62 + 0.042 * (i / 20), 0.88 + 0.0004 * (i / 20)]);
  for (let i = 1; i <= 120; i++) pts.push([0.662 + 0.03 * (i / 120), 0.8804 + 0.0296 * (i / 120)]);
  for (let i = 1; i <= 20; i++) pts.push([0.692 + 0.028 * (i / 20), 0.91 + 0.0006 * (i / 20)]);
  for (let i = 1; i <= 60; i++) pts.push([0.72 + 0.05 * (i / 60), 0.9106 + 0.0194 * (i / 60) ** 0.8]);
  for (let i = 1; i <= 60; i++) pts.push([0.77 + 0.23 * (i / 60), 0.93 - 0.09 * (i / 60) ** 1.3]);
  return pts;
})();
const PEAK = PROFILE.reduce((b, p, i) => (p[1] > PROFILE[b][1] ? i : b), 0);

function standAt(score: number): Pt {
  const s = Math.min(Math.max(score, 0.5), 0.93);
  let lo = 0;
  let hi = PEAK;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (PROFILE[mid][1] <= s) lo = mid;
    else hi = mid;
  }
  const [x0, s0] = PROFILE[lo];
  const [x1, s1] = PROFILE[hi];
  return [x0 + ((s - s0) / (s1 - s0 || 1)) * (x1 - x0), s];
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
};

// Sky through the day: top and bottom colour at each hour.
const SKY: [number, RGB, RGB][] = [
  [0, [16, 23, 56], [44, 56, 104]],
  [4.5, [30, 38, 88], [92, 88, 144]],
  [6.5, [98, 124, 190], [255, 205, 170]],
  [9, [122, 180, 226], [214, 234, 244]],
  [16, [112, 172, 222], [222, 236, 240]],
  [18.5, [92, 92, 164], [250, 172, 146]],
  [20.5, [32, 40, 90], [96, 84, 140]],
  [24, [16, 23, 56], [44, 56, 104]],
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB, a = 1) => `rgba(${c.map(Math.round).join(",")},${a})`;
function skyAt(hour: number): [RGB, RGB] {
  for (let i = 1; i < SKY.length; i++)
    if (hour <= SKY[i][0]) {
      const t = (hour - SKY[i - 1][0]) / (SKY[i][0] - SKY[i - 1][0]);
      return [mix(SKY[i - 1][1], SKY[i][1], t), mix(SKY[i - 1][2], SKY[i][2], t)];
    }
  return [SKY[0][1], SKY[0][2]];
}

const WIDE = { x0: -0.06, x1: 1, s0: 0.42, s1: 1.0 };
const CLOSE = { x0: 0.488, x1: 0.75, s0: 0.8665, s1: 0.9205 };

export default function Mountain(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const font = getComputedStyle(document.documentElement).getPropertyValue("--park") || "sans-serif";
    let shown = latest.current.heading;
    let zoom = latest.current.zoomed ? 1 : 0;
    let clock = latest.current.hoursUsed;
    let walk = 0;
    let arrived = zoom > 0;
    let last = performance.now();
    let frame = 0;
    const backdrop = document.createElement("canvas");
    const g = backdrop.getContext("2d")!;
    let drawnKey = "";

    const draw = (now: number) => {
      const p = latest.current;
      const dt = Math.min((now - last) / 1000, 0.25);
      last = now;
      const ease = (rate: number) => (still ? 1 : 1 - Math.exp(-rate * dt));

      const before = shown;
      shown += (p.heading - shown) * ease(3.2);
      if (Math.abs(p.heading - shown) < 0.000004) shown = p.heading;
      clock += (p.hoursUsed - clock) * ease(1.6);
      // Hold the wide view until the climber gets there, then reveal the wall.
      arrived = p.zoomed && (arrived || shown > 0.866);
      const zt = arrived ? 1 : 0;
      zoom += Math.sign(zt - zoom) * Math.min(Math.abs(zt - zoom), still ? 1 : dt / 2.6);

      const dpr = Math.min(devicePixelRatio || 1, 2);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Camera: shrink the ranges geometrically so the zoom feels even.
      const z = zoom * zoom * (3 - 2 * zoom);
      const span = (a: number, b: number) => a * (b / a) ** z;
      const sx = span(WIDE.x1 - WIDE.x0, CLOSE.x1 - CLOSE.x0);
      const ss = span(WIDE.s1 - WIDE.s0, CLOSE.s1 - CLOSE.s0);
      const kx = (WIDE.x1 - WIDE.x0 - sx) / (WIDE.x1 - WIDE.x0 - (CLOSE.x1 - CLOSE.x0));
      const ks = (WIDE.s1 - WIDE.s0 - ss) / (WIDE.s1 - WIDE.s0 - (CLOSE.s1 - CLOSE.s0));
      let x0 = WIDE.x0 + (CLOSE.x0 - WIDE.x0) * kx;
      let s0 = WIDE.s0 + (CLOSE.s0 - WIDE.s0) * ks;
      // Near the summit, follow the climber up.
      const [wx, ws] = standAt(shown);
      s0 += z * Math.max(0, ws - (s0 + (H < 520 ? 0.5 : 0.66) * ss));
      x0 += z * Math.max(0, wx - (x0 + 0.74 * sx));
      const X = (x: number) => ((x - x0) / sx) * W;
      // On short screens, keep the summit clear of the rank and time.
      const tall = H < 520 ? H - 64 : H;
      const Y = (s: number) => H - ((s - s0) / ss) * tall;

      // Sky. The competition starts at six in the morning.
      const hour = (6 + clock) % 24;
      const [top, low] = skyAt(hour);
      const bright = (top[0] * 0.3 + top[1] * 0.59 + top[2] * 0.11) / 255;
      const night = Math.max(0, Math.min(1, (0.42 - bright) / 0.25));
      const label = bright > 0.45 ? "22,32,58" : "238,243,248";
      const rockTop = mix([84, 104, 150], [40, 52, 98], night);
      const rockLow = mix([46, 62, 108], [20, 28, 62], night);
      const climberY = Y(standAt(shown)[1]);
      const climberX = X(standAt(shown)[0]);
      const atMark = climberX < 74 ? Math.round(climberY / 12) : -1;

      // The scenery is expensive, so it is only redrawn when the camera or the sky moves.
      const key = [zoom.toFixed(4), s0.toFixed(5), x0.toFixed(4), clock.toFixed(2), W, H, dpr, atMark].join();
      if (key !== drawnKey) {
        drawnKey = key;
        backdrop.width = canvas.width;
        backdrop.height = canvas.height;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const sky = g.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, css(top));
        sky.addColorStop(1, css(low));
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);

        if (night > 0)
          for (let i = 0; i < 90; i++) {
            g.fillStyle = `rgba(255,255,255,${night * (0.25 + 0.6 * hash(i + 9))})`;
            const r = 0.5 + hash(i + 40) * 0.9;
            g.beginPath();
            g.arc(hash(i) * W, hash(i + 200) * H * 0.7, r, 0, 7);
            g.fill();
          }

        // Far ridges
        for (let k = 0; k < 2; k++) {
          g.fillStyle = css(mix(low, [40, 54, 98], 0.24 + k * 0.2));
          g.beginPath();
          g.moveTo(0, H);
          for (let px = 0; px <= W + 8; px += 8) {
            const u = (px + z * 60 * (k + 1)) / 130 + k * 31;
            const h = noise(u) * 34 + noise(u * 2.7) * 14 + noise(u * 6.1) * 5;
            g.lineTo(px, H * (0.6 + k * 0.12) + h);
          }
          g.lineTo(W, H);
          g.fill();
        }

        // Rock face
        const line: Pt[] = [];
        let prev: Pt | null = null;
        for (const [x, s] of PROFILE) {
          const q: Pt = [X(x), Y(s)];
          if (prev) {
            const d = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
            const steps = Math.min(60, Math.max(1, Math.ceil(d / 9)));
            for (let i = 1; i <= steps; i++) {
              const a = prev[0] + ((q[0] - prev[0]) * i) / steps;
              const b = prev[1] + ((q[1] - prev[1]) * i) / steps;
              if (a < -120 || a > W + 120) continue;
              const rough = 1.5 + 5 * z;
              line.push([a + noise(b / 17) * rough, b + noise(a / 15 + 50) * rough * 0.45]);
            }
          }
          prev = q;
        }
        const face = () => {
          g.beginPath();
          g.moveTo(line[0][0], H + 400);
          for (const [a, b] of line) g.lineTo(a, b);
          g.lineTo(line[line.length - 1][0], H + 400);
          g.closePath();
        };
        const rock = g.createLinearGradient(0, 0, 0, H);
        rock.addColorStop(0, css(rockTop));
        rock.addColorStop(1, css(rockLow));
        face();
        g.fillStyle = rock;
        g.fill();

        // Contours echo the profile into the rock, like a trail map
        g.save();
        face();
        g.clip();
        g.lineJoin = "round";
        for (let k = 1; k < 26; k++) {
          const off = 5 * k + 1.15 * k * k;
          g.strokeStyle = `rgba(226,234,250,${0.3 * (1 - k / 26)})`;
          g.lineWidth = k % 5 === 0 ? 1.6 : 0.8;
          g.beginPath();
          line.forEach(([a, b], i) => {
            const wob = noise(a / 60 + k * 0.33) * k * 0.8;
            if (i === 0) g.moveTo(a + off * 0.8, b + off + wob);
            else g.lineTo(a + off * 0.8, b + off + wob);
          });
          g.stroke();
        }
        g.restore();

        // Height marks. Text flips to snow where it sits on rock.
        const edge = line.find(([a]) => a >= 40)?.[1] ?? H;
        const gap = ss > 0.3 ? 0.1 : ss > 0.12 ? 0.02 : 0.01;
        g.font = `500 13px ${font}`;
        g.textBaseline = "middle";
        for (let v = Math.ceil(s0 / gap) * gap; v < s0 + ss; v += gap) {
          if (v < 0.499 || v > 0.951 || Math.abs(v - TARGET) < 0.0001) continue;
          const y = Y(v);
          if (y < (H < 520 ? 76 : 96)) continue;
          g.strokeStyle = `rgba(${label},.16)`;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(58, y);
          g.lineTo(W, y);
          g.stroke();
          if (climberX < 74 && Math.abs(climberY - 18 - y) < 40) continue;
          g.fillStyle = y > edge + 6 ? "rgba(238,243,248,.85)" : `rgba(${label},.82)`;
          g.fillText(v.toFixed(2), 24, y);
        }

        // Top five line and flag
        const ty = Y(TARGET);
        g.setLineDash([7, 6]);
        g.strokeStyle = `rgba(${label},.75)`;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(24, ty);
        g.lineTo(W, ty);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = `rgba(${label},1)`;
        g.font = `700 15px ${font}`;
        g.fillText("Top 5 at 0.91", 24, ty - 15);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(backdrop, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Flag
      const [fx, fs] = standAt(0.9102);
      const flagX = X(fx + 0.012);
      const flagY = Y(fs);
      const fh = 20 + 34 * z;
      ctx.strokeStyle = "#eef3f8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(flagX, flagY + 2);
      ctx.lineTo(flagX, flagY - fh);
      ctx.stroke();
      ctx.fillStyle = "#c2255c";
      const wave = still ? 0 : Math.sin(now / 380) * 2.5;
      ctx.beginPath();
      ctx.moveTo(flagX, flagY - fh);
      ctx.quadraticCurveTo(flagX + fh * 0.4, flagY - fh + wave, flagX + fh * 0.75, flagY - fh * 0.78);
      ctx.lineTo(flagX, flagY - fh * 0.55);
      ctx.fill();

      // The camp at 0.88, where most teams stop
      const camp = Math.max(0, z * 1.6 - 0.6);
      if (camp > 0) {
        for (let i = 0; i < 7; i++) {
          const cx = X(0.571 + i * 0.0103 + hash(i) * 0.003);
          const cy = Y(standAt(0.88 - 0.38 * (1 - (0.571 + i * 0.0103) / 0.62) ** 2)[1]) + 2;
          const w = 11 + hash(i + 5) * 6;
          if (night > 0.1) {
            const glow = ctx.createRadialGradient(cx, cy - 5, 1, cx, cy - 5, 26);
            glow.addColorStop(0, `rgba(255,206,130,${0.5 * night * camp})`);
            glow.addColorStop(1, "rgba(255,206,130,0)");
            ctx.fillStyle = glow;
            ctx.fillRect(cx - 26, cy - 31, 52, 52);
          }
          ctx.fillStyle = css(mix([238, 243, 248], [255, 214, 150], night), camp);
          ctx.beginPath();
          ctx.moveTo(cx - w, cy);
          ctx.lineTo(cx, cy - w * 1.15);
          ctx.lineTo(cx + w, cy);
          ctx.fill();
          ctx.fillStyle = css(rockLow, camp * 0.8);
          ctx.beginPath();
          ctx.moveTo(cx - 3, cy);
          ctx.lineTo(cx, cy - w * 0.7);
          ctx.lineTo(cx + 3, cy);
          ctx.fill();
        }
      }

      // Every attempt leaves a mark
      for (const a of p.attempts) {
        const [ax, as] = standAt(a);
        const mx = X(ax);
        const my = Y(as);
        ctx.strokeStyle = "rgba(255,190,60,.62)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(mx + 5, my);
        ctx.lineTo(mx + 17, my + 3);
        ctx.stroke();
      }

      // Climber
      const [cx0, cs] = standAt(shown);
      const cx = X(cx0) - 3 * z;
      const cy = Y(cs) + 1;
      const speed = Math.abs(shown - before);
      const moving = speed > ss * 0.00006;
      if (moving) walk += dt * 11;
      const swing = moving ? Math.sin(walk) : 0.35;
      const u = 1 + 0.35 * z;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(u, u);
      ctx.lineCap = "round";
      ctx.strokeStyle = "#16203a";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(swing * 6, 0);
      ctx.moveTo(0, -13);
      ctx.lineTo(-swing * 6, 0);
      ctx.stroke();
      ctx.fillStyle = "#c2255c";
      ctx.beginPath();
      ctx.roundRect(-9, -27, 7, 13, 3);
      ctx.fill();
      ctx.strokeStyle = "#ffb31a";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(1.5, -23);
      ctx.stroke();
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(1, -22);
      ctx.lineTo(9, -19 - swing * 4);
      ctx.stroke();
      ctx.fillStyle = "#f6d2b0";
      ctx.beginPath();
      ctx.arc(3, -32, 4.6, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#ffb31a";
      ctx.beginPath();
      ctx.arc(2.6, -33.4, 4.9, Math.PI * 0.95, Math.PI * 2.02);
      ctx.fill();
      ctx.restore();

      // Score tag
      const text = shown.toFixed(5);
      ctx.font = `700 26px ${font}`;
      ctx.textBaseline = "middle";
      const tw = ctx.measureText("0.88888").width + 24;
      let tx = cx - tw - 20;
      if (tx < 70) tx = Math.min(cx + 24, W - tw - 12);
      const tY = Math.min(Math.max(cy - 62 * u, H < 520 ? 74 : 100), H - 56);
      ctx.fillStyle = "#ffb31a";
      ctx.beginPath();
      ctx.roundRect(tx, tY, tw, 40, 7);
      ctx.fill();
      ctx.fillStyle = "#16203a";
      ctx.fillText(text, tx + 12, tY + 21.5);

      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const left = HOURS - props.hoursUsed;
  return (
    <canvas
      ref={ref}
      className="mountain"
      role="img"
      aria-label={`Mountain scene. Your best score is ${props.best.toFixed(5)}. The top 5 starts at 0.91. ${left} hours left.`}
    />
  );
}
