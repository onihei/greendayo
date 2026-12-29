import { rng } from "../random";
import type { Bounds } from "./camera";

// 時刻から、教室の光を決める。日の出と日の入りは東京の各月なかば。

type RGB = [number, number, number];

export type Sky = {
  /** 日ざし、空と部屋から回ってくる光、夜の灯り。日なたは、日かげの 3 倍ほど明るい */
  sun: RGB;
  amb: RGB;
  lamp: RGB;
  /** 窓の形の光。左端 x, 上端 y, 右へ行くほど下がる傾き, 横の伸び */
  win: [number, number, number, number];
  /** 窓の桟の影のぼけ (px) */
  soft: number;
  /** まっすぐ来る光の向き (右, 下, 手前)。昼は日ざし、夜は灯り */
  key: RGB;
  /** その光の影が、高さ 1px あたりにのびる x, y と、ぼけ。窓の光と同じ太陽から決める */
  cast: RGB;
  sheen: number;
  /** 0 = 夜、1 = 日ざしあり */
  day: number;
};

export const RISE = [6.85, 6.5, 5.9, 5.2, 4.65, 4.4, 4.6, 5.0, 5.4, 5.8, 6.25, 6.7];
export const SET = [16.85, 17.4, 17.85, 18.25, 18.65, 19.0, 18.95, 18.5, 17.8, 17.1, 16.6, 16.5];
/** 葉の茂り。常緑の木がまじっているので、冬も少し残る */
const LEAF = [0.3, 0.3, 0.45, 0.78, 1, 1, 1, 1, 0.95, 0.8, 0.58, 0.36];
/** 葉は房になって茂り、あいだに空が見える。むらがこの高さより上の所だけに葉を付ける。日ざしの通りが、夏で 5 割、冬で 7 割になるように決めた */
const GAP = [-0.01, -0.01, -0.07, -0.21, -0.29, -0.36, -0.38, -0.38, -0.37, -0.24, -0.13, -0.02];
/** 窓の外の木の形 */
const TREE = 20271;

type Key = { at: number; sun: RGB; amb: RGB; lamp: number; day: number };
// at: 0 = 日の出、1 = 日の入り。その外は時間 (h) を 1 = 1 時間で足す
const KEYS: Key[] = [
  { at: -1.2, sun: [0, 0, 0], amb: [0.415, 0.41, 0.41], lamp: 1, day: 0 },
  { at: -0.35, sun: [0, 0, 0], amb: [0.4, 0.43, 0.5], lamp: 0.8, day: 0 },
  { at: 0.0, sun: [0.64, 0.35, 0.18], amb: [0.42, 0.45, 0.53], lamp: 0.2, day: 0.5 },
  { at: 0.1, sun: [1.1, 0.81, 0.51], amb: [0.45, 0.475, 0.52], lamp: 0, day: 1 },
  { at: 0.3, sun: [1.16, 1.05, 0.86], amb: [0.485, 0.5, 0.515], lamp: 0, day: 1 },
  { at: 0.55, sun: [1.16, 1.06, 0.88], amb: [0.495, 0.5, 0.505], lamp: 0, day: 1 },
  { at: 0.8, sun: [1.25, 0.98, 0.62], amb: [0.47, 0.465, 0.46], lamp: 0, day: 1 },
  { at: 0.93, sun: [1.32, 0.73, 0.3], amb: [0.42, 0.385, 0.375], lamp: 0, day: 1 },
  { at: 1.0, sun: [0.8, 0.34, 0.14], amb: [0.39, 0.365, 0.39], lamp: 0.25, day: 0.6 },
  { at: 1.35, sun: [0, 0, 0], amb: [0.4, 0.405, 0.45], lamp: 0.85, day: 0 },
  { at: 2.2, sun: [0, 0, 0], amb: [0.415, 0.41, 0.41], lamp: 1, day: 0 },
];
const LAMP: RGB = [0.6, 0.575, 0.5];

/** 日の出が 0、日の入りが 1。夜は、そこから 1 時間ごとに 1 ずつ */
export function sunPlace(d: Date): number {
  const mon = d.getMonth() + (d.getDate() - 15) / 30;
  const pick = (t: number[]) => {
    const i = Math.floor(mon), f = mon - i;
    return t[(i + 12) % 12] * (1 - f) + t[(i + 13) % 12] * f;
  };
  const rise = pick(RISE), set = pick(SET);
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  let at = (h - rise) / (set - rise);
  if (at < 0) at = h - rise;
  if (at > 1) at = 1 + (h - set);
  // 日付をまたぐ夜
  return at > 2.2 || at < -1.2 ? 2.2 : at;
}

export const skyAt = (d: Date): Sky => skyOf(sunPlace(d));

export function skyOf(at: number): Sky {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].at <= at) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at)));
  const mix = (x: number, y: number) => x + (y - x) * t;
  const mix3 = (x: RGB, y: RGB): RGB => [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])];
  const lamp = mix(a.lamp, b.lamp);
  const u = Math.min(1, Math.max(0, at));
  // 日が傾くほど、光は低く長く、板の奥まで届く
  const low = Math.pow(Math.abs(u - 0.5) * 2, 1.4);
  // 影ののびる向き。朝夕は横へ長く、昼は下へ短い。窓の光のふちも同じ向きに下がる
  const sx = 0.55 + 1.35 * low, sy = 0.72 - 0.36 * low;
  const cast: RGB = [sx * (1 - lamp), sy + (1.2 - sy) * lamp, 0.02 + 0.2 * lamp];
  return {
    sun: mix3(a.sun, b.sun),
    amb: mix3(a.amb, b.amb),
    lamp: [LAMP[0] * lamp, LAMP[1] * lamp, LAMP[2] * lamp],
    win: [-560 + u * 620, -140 - 280 * (1 - low), sy / sx, 1 + 0.42 * low],
    soft: 11,
    key: norm([-cast[0], -cast[1], 1]),
    cast,
    sheen: 0.012,
    day: mix(a.day, b.day),
  };
}

function norm(v: RGB): RGB {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** 木もれ日の絵 1 枚がおおう範囲 (板の px)。上下左右のはしは、そのまま反対がわへつながる */
export const CANOPY = { x: -420, y: -220, w: 3000, h: 1700 };
/** 幹の立つ所。左右の太い枝は、どちらもここから出る。はじめの板の外なので、板を広げるまで影は壁にだけ落ちる */
const TRUNK = -60;

/**
 * 窓の外の木。1 枚 = [x, y, 角度, 長さ/2, 幅/2, 種類, しなり, 位相]。
 * suns は、茂った葉のすきまを抜けた光の丸。針穴写真と同じで、すきまの形によらず太陽の丸い像になる
 */
export function canopy(d: Date, gapAt?: number): { leaves: Float32Array; suns: Float32Array } {
  const thick = LEAF[d.getMonth()], gap = gapAt ?? GAP[d.getMonth()];
  // 窓の外の木は、一年じゅう同じ木
  const r = rng(TREE);
  const out: number[] = [];
  const p = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28];
  const { w: W, h: H } = CANOPY;
  /** 葉の房。1 つが 40〜60cm */
  const tuft = (x: number, y: number) =>
    0.5 * Math.sin(x * 0.0091 + p[0]) + 0.42 * Math.sin(y * 0.0113 + p[1]) + 0.46 * Math.sin(x * 0.0067 - y * 0.0083 + p[2]) + 0.24 * Math.sin(x * 0.019 + y * 0.0143 + p[3]);
  // 右と下のはしでは、反対がわの続きへ少しずつすりかえる。境目で房が切れない
  const clump = (x0: number, y0: number) => {
    const x = mod(x0, W), y = mod(y0, H), u = Math.max(0, (x - W + 420) / 420), v = Math.max(0, (y - H + 320) / 320);
    const row = (yy: number) => tuft(x, yy) * (1 - u) + (u ? tuft(x - W, yy) * u : 0);
    return row(y) * (1 - v) + (v ? row(y - H) * v : 0);
  };
  // 茂りを変えても木の形は変わらないように、付けない葉のぶんも乱数を使う
  const leaf = (x: number, y: number, a: number, flex: number, ph: number, on: boolean) => {
    const q = r(), edge = (r() - 0.5) * 0.3, l = 19 + r() * 17, w = l * (0.36 + r() * 0.14);
    if (on && q < thick && clump(x, y) + edge > gap) out.push(x, y, a, l, w, 0, flex, ph);
  };
  const bough = (x: number, y: number, a: number, len: number, w: number, depth: number, flex: number, ph: number, on = true) => {
    const step = 34;
    const n = Math.max(2, Math.round(len / step));
    let bend = (r() - 0.5) * 0.1;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      bend += (r() - 0.5) * 0.09;
      a += bend * 0.5 + (depth > 1 ? 0.012 : 0);
      const f = flex + u * 0.3;
      const ww = w * (1 - u * 0.62);
      const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
      // 太い枝は、幹から先だけ
      if (on && (depth > 0 || (nx > TRUNK && x < W + TRUNK))) out.push((x + nx) / 2, (y + ny) / 2, a, step / 2 + 2, ww / 2, 1, f, ph);
      x = nx;
      y = ny;
      if (depth < 3 && i > 0 && r() < 0.42) {
        const side = r() < 0.5 ? -1 : 1, q = r();
        // 房のない所には、細い枝も少ない
        const grow = on && (depth === 0 || clump(x, y) > gap - 0.25 || q < 0.25);
        bough(x, y, a + side * (0.5 + r() * 0.55), len * (0.34 + r() * 0.24), ww * 0.55, depth + 1, f, ph + r() * 2, grow);
      }
      if (depth >= 1) {
        const m = depth >= 2 ? 2 : 1;
        for (let k = 0; k < m; k++) {
          const side = r() < 0.5 ? -1 : 1;
          const la = a + side * (0.5 + r() * 0.8);
          leaf(x + Math.cos(la) * 20 + (r() - 0.5) * 22, y + Math.sin(la) * 20 + (r() - 0.5) * 22, la, f + 0.12, ph + r() * 6, on);
        }
      }
    }
  };
  bough(-80, 260, 0.12, 1500, 23, 0, 0.08, 0.3);
  bough(-60, 900, -0.2, 1080, 16, 0, 0.1, 1.9);
  bough(W + 80, 120, 2.86, 1560, 21, 0, 0.08, 3.1);
  bough(W + 60, 1040, 3.35, 980, 14, 0, 0.1, 4.4);
  bough(1480, -70, 1.25, 860, 14, 0, 0.1, 5.2);
  const inside = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H;
  // 房の奥は葉が重なりあって、空が見えない
  for (let i = 0; i < 7400; i++) {
    const x = r() * (W + 160) - 80, y = r() * (H + 160) - 80, a = r() * 6.28, l = 22 + r() * 16, ph = r() * 6.28, deep = 0.05 + r() * 0.5;
    if (clump(x, y) > gap + deep && r() < thick && inside(x, y)) out.push(x, y, a, l, l * 0.46, 0, 0.34, ph);
  }
  const suns: number[] = [];
  for (let i = 0; i < 3700; i++) {
    const x = r() * (W + 160) - 80, y = r() * (H + 160) - 80, far = r(), ph = r() * 6.28, b = r(), rim = 0.12 + r() * 0.9;
    const c = clump(x, y) - gap;
    // 房のふちほど、すきまが多い
    // 幹のうしろからは、光は来ない
    if (c < 0.02 || c > rim || !inside(x, y) || Math.abs(mod(x - TRUNK + W / 2, W) - W / 2) < 62) continue;
    const R = 9 + far * far * 13;
    suns.push(x, y, 0, R, R, 2, 0.3 + far * 0.16, ph + Math.floor(b * 5) * 10);
  }
  // 幹と、上からさがる枝のつけ根。上下にもつながるように、1 周して元の所へ戻る
  const limb = (n: number, at: (u: number) => [number, number, number]) => {
    for (let i = 0; i < n; i++) {
      const [x0, y0, w0] = at(i / n), [x1, y1, w1] = at((i + 1) / n), l = Math.hypot(x1 - x0, y1 - y0);
      out.push((x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0), l / 2 + 2, (w0 + w1) / 4, 1, 0.02, 0.4);
    }
  };
  limb(48, (u) => [TRUNK + 15 * Math.sin(u * 6.283 + 0.6) + 7 * Math.sin(u * 12.566), u * H, 84 + 9 * Math.sin(u * 6.283 + 2)]);
  limb(44, (u) => [W + TRUNK - u * (W + TRUNK - 1480), H - 250 + u * 180 - Math.sin(u * 3.14) * 90, 22 - 8 * u]);
  for (let i = 0; i < out.length; i += 8) {
    out[i] = mod(out[i], W);
    out[i + 1] = mod(out[i + 1], H);
  }
  return { leaves: new Float32Array(out), suns: new Float32Array(suns) };
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** はしにかかる葉を、反対がわにも置く。揺れてもはみ出さないだけの幅を取る */
export function tiled(d: Float32Array, pad = 130): Float32Array {
  const { w, h } = CANOPY, out = [...d];
  for (let i = 0; i < d.length; i += 8) {
    const x = d[i], y = d[i + 1], xs = x < pad ? [0, w] : x > w - pad ? [0, -w] : [0], ys = y < pad ? [0, h] : y > h - pad ? [0, -h] : [0];
    for (const dx of xs) for (const dy of ys) if (dx || dy) out.push(x + dx, y + dy, ...d.subarray(i + 2, i + 8));
  }
  return new Float32Array(out);
}

/** 照り返しのまん中。灯りや窓を板に映した像なので、目が動くとその 6 割だけ付いてくる */
export function sheenAt(b: Bounds, camX: number, camY: number, sky: Sky): [number, number] {
  const night = 1 - sky.day;
  const lx = b.left - 260 + night * ((b.right - b.left) / 2 + 260);
  const ly = b.top + 260 - night * 240;
  return [lx + (camX - lx) * 0.42, ly + (camY - ly) * 0.42];
}
