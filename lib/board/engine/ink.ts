import type { Ink } from "../layout";

/** 線の節を詰めておく入れ物。1 節 = 11 個の数 (x0 y0 x1 y1 / 太さ x2 力 x2 / 長さ x2 種) */
export class Segs {
  buf = new Float32Array(11 * 256);
  n = 0;

  clear(): this {
    this.n = 0;
    return this;
  }
  add(x0: number, y0: number, x1: number, y1: number, a: number, b: number, c: number, d: number, u0: number, u1: number, seed: number): void {
    const o = this.n * 11;
    if (o + 11 > this.buf.length) {
      const next = new Float32Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    const f = this.buf;
    f[o] = x0; f[o + 1] = y0; f[o + 2] = x1; f[o + 3] = y1;
    f[o + 4] = a; f[o + 5] = b; f[o + 6] = c; f[o + 7] = d;
    f[o + 8] = u0; f[o + 9] = u1; f[o + 10] = seed;
    this.n++;
  }
  view(): Float32Array {
    return this.buf.subarray(0, this.n * 11);
  }

  /** 線の、頭から測って a..b の長さのぶんだけを足す。b までに線が終われば、その長さを返す */
  ink(k: Ink, a = 0, b = Infinity): number {
    const p = k.pts;
    const n = p.length / 4;
    if (n === 1 || (n > 1 && inkLength(k) < 0.01)) {
      if (a <= 0) this.add(p[0], p[1], p[0] + 0.01, p[1], p[2], p[2], p[3], p[3], 0, 0.01, k.seed);
      return 0.01;
    }
    let u = 0;
    for (let i = 1; i < n; i++) {
      const o = i * 4;
      const len = Math.hypot(p[o] - p[o - 4], p[o + 1] - p[o - 3]);
      const s = Math.max(a, u), e = Math.min(b, u + len);
      if (e > s && len > 0) {
        const t0 = (s - u) / len, t1 = (e - u) / len;
        const at = (j: number, t: number) => p[o - 4 + j] + (p[o + j] - p[o - 4 + j]) * t;
        this.add(at(0, t0), at(1, t0), at(0, t1), at(1, t1), at(2, t0), at(2, t1), at(3, t0), at(3, t1), s, e, k.seed);
      }
      u += len;
      if (u >= b) break;
    }
    return u;
  }
}

const lengths = new WeakMap<Ink, number>();
export function inkLength(k: Ink): number {
  let l = lengths.get(k);
  if (l === undefined) {
    l = 0;
    for (let i = 4; i < k.pts.length; i += 4) l += Math.hypot(k.pts[i] - k.pts[i - 4], k.pts[i + 1] - k.pts[i - 3]);
    lengths.set(k, l);
  }
  return l;
}

/** 線の、頭から u の長さにある点 */
export function inkPoint(k: Ink, u: number): [number, number] {
  const p = k.pts;
  let acc = 0;
  for (let i = 4; i < p.length; i += 4) {
    const len = Math.hypot(p[i] - p[i - 4], p[i + 1] - p[i - 3]);
    if (acc + len >= u && len > 0) {
      const t = (u - acc) / len;
      return [p[i - 4] + (p[i] - p[i - 4]) * t, p[i - 3] + (p[i + 1] - p[i - 3]) * t];
    }
    acc += len;
  }
  return [p[p.length - 4], p[p.length - 3]];
}

export type Box = { x: number; y: number; w: number; h: number };

export function inkBox(inks: Iterable<Ink>, pad: number): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of inks)
    for (let i = 0; i < k.pts.length; i += 4) {
      const w = k.pts[i + 2];
      x0 = Math.min(x0, k.pts[i] - w);
      y0 = Math.min(y0, k.pts[i + 1] - w);
      x1 = Math.max(x1, k.pts[i] + w);
      y1 = Math.max(y1, k.pts[i + 1] + w);
    }
  return x1 < x0 ? null : { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}
