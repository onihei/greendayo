import { SMEAR_PATH } from "@/types/board";
import type { Ink } from "./layout";

// 手描きの線と、黒板消しの通り道を、Firestore に入れる短い文字列にする。
// 座標は 0.5px 刻みの差分。1 点 3 バイト。

const W0 = 1.1, W1 = 3.6;
const q15 = (v: number, a: number, b: number) => Math.max(0, Math.min(15, Math.round(((v - a) / (b - a)) * 15)));

function b64(bytes: number[] | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 4096) s += String.fromCharCode(...u.subarray(i, i + 4096));
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  try {
    const t = atob(s);
    const u = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
    return u;
  } catch {
    return new Uint8Array(0);
  }
}
const i16 = (v: number) => {
  const n = Math.max(-32768, Math.min(32767, Math.round(v))) & 0xffff;
  return [n & 255, n >> 8];
};

/** 点を間引く。線からのずれが tol を超えない範囲で、まっすぐなところの点を捨てる */
export function thin(p: ArrayLike<number>, stride: number, tol: number): number[] {
  const n = p.length / stride;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * stride], ay = p[a * stride + 1];
    const dx = p[b * stride] - ax, dy = p[b * stride + 1] - ay;
    const l = Math.hypot(dx, dy) || 1e-6;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const ex = p[i * stride] - ax, ey = p[i * stride + 1] - ay;
      const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / (l * l)));
      const d = Math.hypot(ex - dx * t, ey - dy * t);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    // 差分が 1 バイトに収まるように、長い節は途中でも切る
    if (at > 0 && (worst > tol || l > 55)) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    } else if (b - a > 1 && l > 55) {
      const m = (a + b) >> 1;
      keep[m] = 1;
      stack.push([a, m], [m, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

export function encodeInks(inks: Ink[], ox: number, oy: number): string {
  const out: number[] = [];
  for (const k of inks) {
    const p = k.pts;
    const idx = thin(p, 4, 0.28);
    out.push(k.color, idx.length & 255, idx.length >> 8, Math.floor(k.seed * 256) & 255);
    let px = 0, py = 0;
    idx.forEach((i, j) => {
      const x = Math.round((p[i * 4] - ox) * 2), y = Math.round((p[i * 4 + 1] - oy) * 2);
      const wp = (q15(p[i * 4 + 2], W0, W1) << 4) | q15(p[i * 4 + 3], 0, 1);
      const dx = x - px, dy = y - py;
      if (j === 0 || Math.abs(dx) > 126 || Math.abs(dy) > 126) out.push(128, ...i16(x), ...i16(y), wp);
      else out.push(dx & 255, dy & 255, wp);
      px = x;
      py = y;
    });
  }
  return b64(out);
}

export function decodeInks(s: string): Ink[] {
  const b = unb64(s);
  const out: Ink[] = [];
  let k = 0;
  const s8 = (v: number) => (v > 127 ? v - 256 : v);
  const s16 = (o: number) => ((b[o] | (b[o + 1] << 8)) << 16) >> 16;
  while (k + 4 <= b.length) {
    const color = Math.min(4, b[k]), n = b[k + 1] | (b[k + 2] << 8), seed = b[k + 3] / 256;
    k += 4;
    const pts = new Float32Array(n * 4);
    let x = 0, y = 0, i = 0;
    for (; i < n; i++) {
      // 途中で切れたデータは、そこまでを描く
      if (k + (b[k] === 128 ? 6 : 3) > b.length) {
        k = b.length;
        break;
      }
      if (b[k] === 128) {
        x = s16(k + 1);
        y = s16(k + 3);
        k += 5;
      } else {
        x += s8(b[k]);
        y += s8(b[k + 1]);
        k += 2;
      }
      const wp = b[k++];
      pts[i * 4] = x / 2;
      pts[i * 4 + 1] = y / 2;
      pts[i * 4 + 2] = W0 + ((wp >> 4) / 15) * (W1 - W0);
      pts[i * 4 + 3] = (wp & 15) / 15;
    }
    if (i > 0) out.push({ pts: i === n ? pts : pts.slice(0, i * 4), color, seed });
  }
  return out;
}

/** ひとこすりの文字列の長さの上限。ふつうは 100 字ほど */
const WIPE_MAX = 12000;

/** 黒板消しのひとこすり。half は幅の半分、short は厚みの半分 */
export type Wipe = { half: number; short: number; seed: number; pts: Float32Array };

export function encodeWipe(w: Wipe, ox: number, oy: number): string {
  const idx = thin(w.pts, 2, 2.5);
  const out = [Math.min(255, Math.round(w.half)), Math.min(255, Math.round(w.short)), Math.floor(w.seed * 256) & 255];
  for (const i of idx) out.push(...i16(w.pts[i * 2] - ox), ...i16(w.pts[i * 2 + 1] - oy));
  return b64(out);
}

export function decodeWipe(s: string): Wipe | null {
  if (s.length > WIPE_MAX) return null;
  const b = unb64(s);
  const n = Math.floor((b.length - 3) / 4);
  if (n < 1) return null;
  const pts = new Float32Array(n * 2);
  for (let i = 0; i < n * 2; i++) pts[i] = ((b[3 + i * 2] | (b[4 + i * 2] << 8)) << 16) >> 16;
  return { half: b[0], short: b[1], seed: b[2] / 256, pts };
}

/** 何度もこすった道を、1 つの文字列に。長すぎるときは、あとからこすったほうを残す */
export function packRuns(runs: Wipe[], ox: number, oy: number): string {
  let out = "";
  for (let i = runs.length - 1; i >= 0; i--) {
    const one = encodeWipe(runs[i], ox, oy);
    if (out.length + one.length + 1 > SMEAR_PATH) break;
    out = out ? `${one}.${out}` : one;
  }
  return out;
}

export function unpackRuns(s: string, ox: number, oy: number): Wipe[] {
  return s.split(".").map(decodeWipe).filter((w): w is Wipe => w !== null && w.half > 0)
    .map((w) => ({ ...w, pts: w.pts.map((v, i) => v + (i % 2 ? oy : ox)) }));
}

/** 点が、黒板消しの通ったところに入っているか */
export function wiped(w: Wipe, x: number, y: number, from = 0): boolean {
  const p = w.pts;
  const n = p.length / 2;
  const h = w.half * 0.95;
  if (n === 1) return Math.abs(x - p[0]) < w.short && Math.abs(y - p[1]) < h;
  for (let i = Math.max(1, from); i < n; i++) {
    const ax = p[i * 2 - 2], ay = p[i * 2 - 1];
    const dx = p[i * 2] - ax, dy = p[i * 2 + 1] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const ex = x - ax - dx * t, ey = y - ay - dy * t;
    if (ex * ex + ey * ey < h * h) return true;
  }
  return false;
}
