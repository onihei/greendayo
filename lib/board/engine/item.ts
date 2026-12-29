import { CHALKS, type Article, type ChalkColor } from "@/types/article";
import { CHALK, ERASER } from "../tuning";
import { hash } from "../random";
import { handOf } from "../hand";
import { loadGlyphs } from "../glyphs";
import { chalkWidth, layoutText, type Ink, type Stamp } from "../layout";
import { decodeInks, decodeWipe, wiped, type Wipe } from "../strokes";
import { inkBox, inkLength, inkPoint, Segs, type Box } from "./ink";
import type { InkTex, Renderer, RGB } from "./renderer";

export const CHALK_RGB: Record<ChalkColor, RGB> = {
  white: [0.86, 0.85, 0.81],
  yellow: [0.89, 0.7, 0.12],
  pink: [0.88, 0.3, 0.36],
  blue: [0.27, 0.56, 0.85],
  green: [0.47, 0.78, 0.3],
};
export const chalkRgb = (i: number): RGB => CHALK_RGB[CHALKS[i] ?? "white"];

const segs = new Segs();
const wsegs = new Segs();

export function wipeSegs(w: Wipe, ox: number, oy: number, from = 1, out: Segs = wsegs.clear()): Segs {
  const p = w.pts, n = p.length / 2;
  if (n === 1) {
    out.add(p[0] - ox - 1, p[1] - oy, p[0] - ox + 1, p[1] - oy, w.half, w.half, 1, 1, 0, 2, w.seed);
    return out;
  }
  let u = 0;
  for (let i = 1; i < n; i++) {
    const x0 = p[i * 2 - 2], y0 = p[i * 2 - 1], x1 = p[i * 2], y1 = p[i * 2 + 1];
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (i >= from) out.add(x0 - ox, y0 - oy, x1 - ox, y1 - oy, w.half, w.half, i === 1 ? 1 : 0, i === n - 1 ? 1 : 0, u, u + l, w.seed);
    u += l;
  }
  return out;
}

/** チョークの書きこみ 1 件 (字または手描き) */
export class ChalkItem {
  inks: Ink[] = [];
  stamps: Stamp[] = [];
  tex: InkTex | null = null;
  used = 0;
  ready = false;
  mono = true;
  tint: RGB = CHALK_RGB.white;
  /** 触れる範囲 (書きこみの左上から測る) */
  box: Box = { x: 0, y: 0, w: 1, h: 1 };
  wipes: Wipe[] = [];
  private samples: Float32Array = new Float32Array(0);
  private gone: Uint8Array = new Uint8Array(0);
  private goneN = 0;
  /** 書かれていく途中 */
  write: { cost: Float32Array; total: number; dur: number; t: number; at: number } | null = null;
  /** 消えていく途中 (0..1) */
  fade = 0;
  leaving = false;
  /** 黒板消しが、ひとりでに走っている */
  wiping = false;
  /** 引きずった粉を描くか。くもりへ移したら 0 */
  drag = 1;
  tip: [number, number] | null = null;

  constructor(public art: Exclude<Article, { kind: "photo" }>) {}

  get x(): number {
    return this.art.left;
  }
  get y(): number {
    return this.art.top;
  }

  async build(): Promise<void> {
    const a = this.art;
    if (a.kind === "text") {
      await loadGlyphs(a.content + a.signature);
      const hand = handOf(a.hand);
      const salt = hash(a.id);
      const L = layoutText(a.content, a.size, a.width, hand, salt);
      this.inks = L.chars.flatMap((c) => c.inks);
      this.stamps = L.chars.flatMap((c) => (c.stamp ? [c.stamp] : []));
      const ci = CHALKS.indexOf(a.color);
      if (a.signature) {
        // 名前は小さく、右下に。引いた画面でも読める大きさは残す
        const s = Math.min(CHALK.name[1], Math.max(CHALK.name[0], a.size * 0.5));
        const N = layoutText(a.signature, s, 9999, hand, salt + 1);
        const x = Math.max(a.size * 0.6, L.width - N.width - 2), y = L.height + s * 0.1;
        for (const c of N.chars) {
          for (const k of c.inks) {
            for (let i = 0; i < k.pts.length; i += 4) {
              k.pts[i] += x;
              k.pts[i + 1] += y;
              k.pts[i + 3] *= 0.86;
            }
            this.inks.push(k);
          }
          if (c.stamp) this.stamps.push({ ...c.stamp, x: c.stamp.x + x, y: c.stamp.y + y });
        }
      }
      for (const k of this.inks) k.color = ci;
    } else {
      this.inks = decodeInks(a.strokes);
    }
    const colors = new Set(this.inks.map((k) => k.color));
    this.mono = colors.size <= 1;
    this.tint = chalkRgb(this.inks[0]?.color ?? (a.kind === "text" ? CHALKS.indexOf(a.color) : 0));
    const b = inkBox(this.inks, 2) ?? { x: 0, y: 0, w: 4, h: 4 };
    let { x, y } = b, x1 = b.x + b.w, y1 = b.y + b.h;
    if (!this.inks.length && this.stamps.length) [x, y, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of this.stamps) {
      x = Math.min(x, s.x - s.size * 0.6);
      y = Math.min(y, s.y - s.size * 0.6);
      x1 = Math.max(x1, s.x + s.size * 0.6);
      y1 = Math.max(y1, s.y + s.size * 0.6);
    }
    this.box = { x, y, w: x1 - x, h: y1 - y };
    this.sample();
    this.setWipes(a.wipes);
    this.ready = true;
  }

  /** どれだけ消えたかを数えるための点 */
  private sample(): void {
    let total = 0;
    for (const k of this.inks) total += inkLength(k);
    const step = Math.max(3, total / 420);
    const p: number[] = [];
    for (const k of this.inks) {
      const l = inkLength(k);
      for (let u = Math.min(step / 2, l / 2); u <= l; u += step) p.push(...inkPoint(k, u));
    }
    for (const s of this.stamps)
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) p.push(s.x + i * s.size * 0.32, s.y + j * s.size * 0.32);
    this.samples = Float32Array.from(p);
    this.gone = new Uint8Array(p.length / 2);
    this.goneN = 0;
  }

  setWipes(list: string[]): void {
    this.wipes = list.map(decodeWipe).filter((w): w is Wipe => w !== null);
    this.gone.fill(0);
    this.goneN = 0;
    for (const w of this.wipes) this.mark(w);
  }

  /** 消えた割合 */
  get erased(): number {
    return this.gone.length ? this.goneN / this.gone.length : 0;
  }

  /** こすった所の点を消えたことにする。新しく消えた点を返す (粉を散らすのに使う) */
  mark(w: Wipe, from = 0, ox = 0, oy = 0): [number, number][] {
    const out: [number, number][] = [];
    const s = this.samples;
    for (let i = 0; i < this.gone.length; i++) {
      if (this.gone[i] || !wiped(w, s[i * 2] + ox, s[i * 2 + 1] + oy, from)) continue;
      this.gone[i] = 1;
      this.goneN++;
      out.push([s[i * 2] + this.x, s[i * 2 + 1] + this.y]);
    }
    return out;
  }

  /** 線に近い点までの距離 (板の px)。触った書きこみを選ぶのに使う */
  distance(wx: number, wy: number): number {
    const x = wx - this.x, y = wy - this.y;
    let d = Infinity;
    for (let i = 0; i < this.gone.length; i++) {
      if (this.gone[i]) continue;
      d = Math.min(d, Math.hypot(this.samples[i * 2] - x, this.samples[i * 2 + 1] - y));
    }
    return d;
  }

  startWriting(wait = 0): void {
    const cost = new Float32Array(this.inks.length + 1);
    this.inks.forEach((k, i) => {
      cost[i + 1] = cost[i] + inkLength(k) + 16;
    });
    const n = this.inks.length;
    const dur = Math.min(CHALK.replay.max, CHALK.replay.base + n * CHALK.replay.perStroke);
    this.write = { cost, total: cost[n], dur, t: -wait, at: 0 };
  }

  bake(r: Renderer): void {
    if (this.tex || !this.ready) return;
    const pad = 16;
    const b = this.box;
    const big = Math.max(b.w, b.h);
    this.tex = r.createInk({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 }, big > 900 ? 1.4 : 2, this.mono);
    if (!this.write) this.bakeAll(r);
    segs.clear();
    for (const w of this.wipes) r.addWipe(this.tex, wipeSegs(w, 0, 0), w.short, 0.7);
  }

  private bakeAll(r: Renderer): void {
    const t = this.tex!;
    if (this.mono) {
      segs.clear();
      for (const k of this.inks) segs.ink(k);
      r.addInk(t, segs);
      for (const s of this.stamps) r.addStamp(t, s, chalkWidth(s.size));
      return;
    }
    // 色ごとにまとめ、重なる順は守る
    let i = 0;
    while (i < this.inks.length) {
      const c = this.inks[i].color;
      segs.clear();
      while (i < this.inks.length && this.inks[i].color === c) segs.ink(this.inks[i++]);
      r.overInk(t, segs, chalkRgb(c));
    }
  }

  /** 書かれていく線を進める。チョークの先の位置を tip に入れる */
  advance(r: Renderer, dt: number): void {
    const w = this.write;
    if (!w || !this.tex) return;
    w.t += dt;
    if (w.t <= 0) return;
    const goal = Math.min(1, w.t / w.dur) * w.total;
    segs.clear();
    this.tip = null;
    let i = 0;
    while (i < this.inks.length && w.cost[i + 1] <= w.at) i++;
    for (; i < this.inks.length && w.cost[i] < goal; i++) {
      const k = this.inks[i];
      const a = Math.max(0, w.at - w.cost[i]), b = goal - w.cost[i];
      segs.clear();
      segs.ink(k, a, b);
      if (this.mono) r.addInk(this.tex, segs);
      else r.addInk(this.tex, segs, chalkRgb(k.color));
      const l = inkLength(k);
      this.tip = b < l ? inkPoint(k, b) : null;
    }
    w.at = goal;
    if (w.t >= w.dur) {
      this.write = null;
      this.tip = null;
      if (!this.mono || this.stamps.length) {
        r.clearInk(this.tex);
        this.bakeAll(r);
      }
    }
  }

  tick(dt: number): boolean {
    if (!this.leaving) return false;
    if (this.wiping) return true;
    this.fade = Math.min(1, this.fade + dt / ERASER.fade);
    return this.fade < 1;
  }

  free(r: Renderer): void {
    r.freeInk(this.tex);
    this.tex = null;
  }
}
