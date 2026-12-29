import { handOf } from "@/lib/board/hand";
import { layoutText, type Ink, type Stamp, type TextInk } from "@/lib/board/layout";
import { inkLength } from "@/lib/board/engine/ink";
import { rng } from "@/lib/board/random";

// 紙にペンで書いた字。黒板と同じ書き順データと「その人の字」を、細い線で Canvas 2D に描く。

export const PEN = {
  /** 線の太さ。字の大きさに対する比 (5mm の字に 0.38mm のゲルペン) */
  nib: 0.072,
  /** 画数の多い字を書くときの太さの割合。ペンの先は太さが変わらないので、チョークほどは細くならない */
  least: 0.89,
  /** 行の間隔 */
  pitch: 1.5,
  /** 1 画にかける手間 = 長さ (字の大きさ単位) + 次の画へ動く分 */
  lift: 0.32,
  /** 書く速さ (手間 / 秒)。短い文はゆっくり、長い文は合計がこの秒に収まるように速く */
  slow: 17,
  longest: 7,
  /** 届いた分を追いかけて書くとき。残りをこの秒で書き切る速さにする */
  chase: 2.6,
  fast: 190,
};

/** ペンの色。人ごとに決まる */
export const PENS = ["#26375f", "#2b2b2e", "#2a6a4c", "#7a3a7e", "#9c3f2c", "#1f6f8f"] as const;
export const penOf = (hand: number): string => PENS[Math.floor(hand / 5) % PENS.length];
/** 1 冊のノートに 2 人で書くときの、それぞれの色。同じ色なら、片方が持ちかえる (どちらの画面でも同じ人が替わる) */
export function pensOf(a: { id: string; hand: number }, b: { id: string; hand: number }): Record<string, string> {
  const x = penOf(a.hand), y = penOf(b.hand), other = PENS[(PENS.indexOf(y as (typeof PENS)[number]) + 2) % PENS.length];
  return x !== y ? { [a.id]: x, [b.id]: y } : a.id < b.id ? { [a.id]: x, [b.id]: other } : { [a.id]: other, [b.id]: y };
}

type Part = { ink: Ink; from: number; cost: number } | { stamp: Stamp; from: number; cost: number };
export type PenText = { layout: TextInk; parts: Part[]; total: number };

export function penText(text: string, size: number, wrap: number, seed: number, salt: number, pitch: number, sit?: number, nib: number = PEN.nib): PenText {
  const layout = layoutText(text, size, wrap, handOf(seed), salt, pitch, size * nib, sit, nib === PEN.nib ? PEN.least : undefined);
  const parts: Part[] = [];
  let from = 0;
  for (const c of layout.chars) {
    for (const ink of c.inks) {
      const cost = inkLength(ink) / size + PEN.lift;
      parts.push({ ink, from, cost });
      from += cost;
    }
    if (c.stamp) {
      parts.push({ stamp: c.stamp, from, cost: 2 });
      from += 2;
    }
  }
  return { layout, parts, total: from };
}

/** 書き終わりまでの速さ (手間 / 秒) */
export const penRate = (total: number) => Math.max(PEN.slow, total / PEN.longest);

/** a..b の手間のぶんだけ、線を足す */
export function drawPen(g: CanvasRenderingContext2D, t: PenText, color: string, a: number, b: number): void {
  g.fillStyle = color;
  for (const p of t.parts) {
    if (p.from + p.cost <= a || p.from >= b) continue;
    if ("stamp" in p) {
      if (p.from >= a) drawStamp(g, p.stamp, color);
      continue;
    }
    const len = p.cost - PEN.lift, whole = inkLength(p.ink);
    if (len <= 0) continue;
    const u0 = Math.max(0, (a - p.from) / len) * whole;
    const u1 = Math.min(1, (b - p.from) / len) * whole;
    if (u1 > u0 || whole < 0.01) segment(g, p.ink, u0, u1);
  }
}

/** 線の u0..u1 を塗る。節ごとの丸と台形を 1 つの形にして塗るので、重なりは濃くならない */
function segment(g: CanvasRenderingContext2D, k: Ink, u0: number, u1: number): void {
  const p = k.pts, n = p.length / 4;
  g.beginPath();
  if (n === 1 || inkLength(k) < 0.01) {
    g.arc(p[0], p[1], p[2], 0, 6.284);
    g.fill();
    return;
  }
  let u = 0;
  for (let i = 1; i < n; i++) {
    const o = i * 4;
    const dx = p[o] - p[o - 4], dy = p[o + 1] - p[o - 3];
    const l = Math.hypot(dx, dy);
    const s = Math.max(u0, u), e = Math.min(u1, u + l);
    if (l > 0 && e > s) {
      const t0 = (s - u) / l, t1 = (e - u) / l;
      const x0 = p[o - 4] + dx * t0, y0 = p[o - 3] + dy * t0, x1 = p[o - 4] + dx * t1, y1 = p[o - 3] + dy * t1;
      const w0 = nib(p, o - 4, o, t0), w1 = nib(p, o - 4, o, t1);
      const nx = -dy / l, ny = dx / l;
      g.moveTo(x0 + nx * w0, y0 + ny * w0);
      g.lineTo(x0 - nx * w0, y0 - ny * w0);
      g.lineTo(x1 - nx * w1, y1 - ny * w1);
      g.lineTo(x1 + nx * w1, y1 + ny * w1);
      g.closePath();
      g.moveTo(x0 + w0, y0);
      g.arc(x0, y0, w0, 0, 6.284);
      g.moveTo(x1 + w1, y1);
      g.arc(x1, y1, w1, 0, 6.284);
    }
    u += l;
    if (u >= u1) break;
  }
  g.fill();
}

/** 太さの半分。力を入れたところは少し太い */
function nib(p: Float32Array, a: number, b: number, t: number): number {
  const w = p[a + 2] + (p[b + 2] - p[a + 2]) * t;
  const f = p[a + 3] + (p[b + 3] - p[a + 3]) * t;
  return w * (0.72 + 0.34 * f);
}

/** 小さく写した黒板の字。チョークの太さの、字の大きさに対する比 */
export const CHALK_NIB = 0.098;
let grain: HTMLCanvasElement | null = null;

/** 板のざらつきのぶん、線の中をかすれさせて、チョークの字にする */
export function chalked(g: CanvasRenderingContext2D, dpr: number): void {
  if (!grain) {
    const N = 192, r = rng(41), im = new ImageData(N, N), k = Math.max(1, Math.round(dpr));
    const n = Math.ceil(N / k), v = Float32Array.from({ length: n * n }, () => r());
    const at = (i: number, j: number) => v[((j + n) % n) * n + ((i + n) % n)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = Math.floor(x / k), j = Math.floor(y / k);
      const e = at(i, j) * 0.5 + (at(i + 1, j) + at(i - 1, j) + at(i, j + 1) + at(i, j - 1)) * 0.125;
      im.data[(y * N + x) * 4 + 3] = 255 * Math.min(0.82, Math.max(0, (e - 0.57) / 0.2)) * (0.75 + 0.25 * r());
    }
    grain = document.createElement("canvas");
    grain.width = grain.height = N;
    grain.getContext("2d")!.putImageData(im, 0, 0);
  }
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = g.createPattern(grain, "repeat")!;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.restore();
}

const stamps = new Map<string, HTMLCanvasElement>();

/** 絵文字は、輪郭と濃いところだけをペンの線で写す */
function drawStamp(g: CanvasRenderingContext2D, s: Stamp, color: string): void {
  const N = 72;
  const key = s.ch + color;
  let c = stamps.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = N;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.font = `${N * 0.78}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(s.ch, N / 2, N * 0.54);
    const im = x.getImageData(0, 0, N, N), d = im.data;
    const v = new Float32Array(N * N);
    for (let i = 0; i < v.length; i++) {
      const a = d[i * 4 + 3] / 255;
      v[i] = 1 - a + ((d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255) * a;
    }
    const at = (i: number, j: number) => v[Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i))];
    const [r, gg, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const gx = at(i + 1, j - 1) + 2 * at(i + 1, j) + at(i + 1, j + 1) - at(i - 1, j - 1) - 2 * at(i - 1, j) - at(i - 1, j + 1);
        const gy = at(i - 1, j + 1) + 2 * at(i, j + 1) + at(i + 1, j + 1) - at(i - 1, j - 1) - 2 * at(i, j - 1) - at(i + 1, j - 1);
        const edge = Math.min(1, Math.max(0, Math.hypot(gx, gy) - 0.35) * 1.3);
        const dark = Math.max(0, 0.42 - at(i, j)) * 1.9;
        const o = (j * N + i) * 4;
        d[o] = r;
        d[o + 1] = gg;
        d[o + 2] = b;
        d[o + 3] = Math.min(1, edge + dark) * 255;
      }
    x.putImageData(im, 0, 0);
    stamps.set(key, c);
  }
  g.save();
  g.translate(s.x, s.y);
  g.rotate(s.angle);
  g.drawImage(c, -s.size * 0.58, -s.size * 0.58, s.size * 1.16, s.size * 1.16);
  g.restore();
}
