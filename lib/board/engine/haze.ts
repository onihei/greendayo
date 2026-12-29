import { CHALKS, type Article } from "@/types/article";
import type { Smear } from "@/types/board";
import { SMEAR } from "../tuning";
import { smooth } from "../ease";
import { hash, rng } from "../random";
import { packRuns, unpackRuns, type Wipe } from "../strokes";
import { inkLength, type Box } from "./ink";
import { chalkRgb, type ChalkItem } from "./item";
import type { InkTex, Rect, Renderer } from "./renderer";

/** 1 歩ぶんの四角。at は、うしろの辺と前の辺が道のどこか */
type Step = { a: number[]; b: number[]; c: number[]; d: number[]; at: [number, number]; from: number };

/**
 * 黒板消しの長い辺が通った面を、1 歩ごとに四角で足していく。1 点 = x, y, 通った長さ, 布の上の位置 (-1..1), 粉の量。
 * 切り返す所と離す所では手の力が抜けるので、粉はうすく終わる。どこで切り返すかは通りすぎるまで分からないから、
 * SMEAR.edge ぶん遅らせて置く (そこはまだ、黒板消しの下に隠れている)
 */
class Sweep {
  private at: [number, number] | null = null;
  private a = 0;
  private load = 0;
  private pile = 0;
  private dir: [number, number] = [0, 0];
  private wait: Step[] = [];
  /** 最後に切り返した所 */
  private turned: number;

  constructor(readonly half: number, private ink: Rect, private u: number) {
    this.turned = u;
  }

  /** いまの向き (長い辺の角度) */
  get angle(): number {
    return this.a;
  }

  to(x: number, y: number, out: number[]): void {
    if (!this.at) {
      this.at = [x, y];
      return;
    }
    const [x0, y0] = this.at, n = Math.ceil(Math.hypot(x - x0, y - y0) / 14);
    for (let i = 1; i <= n; i++) this.step(x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n, out);
  }

  /** 板から離す */
  lift(out: number[]): void {
    this.flush(out, 0);
  }

  /** まだ置いていない四角のうち、先が far より離れたものを置く。0 なら、ここで切り返すので、ぜんぶ */
  private flush(out: number[], far: number): void {
    const edge = SMEAR.edge, press = (d: number) => 0.12 + 0.88 * smooth(0, edge, d);
    while (this.wait.length && this.u - this.wait[0].at[1] >= far) {
      const { a, b, c, d, at, from } = this.wait.shift()!;
      const k = at.map((s) => press(s - from) * (far ? 1 : press(this.u - s)));
      const put = (p: number[], w: number) => out.push(p[0], p[1], p[2], p[3], p[4] * w);
      for (const p of [a, b, c, c, b, d]) put(p, p === a || p === b ? k[0] : k[1]);
    }
  }

  private step(x: number, y: number, out: number[]): void {
    const [px, py] = this.at!, dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
    if (d < 1e-3) return;
    const h = this.half, [l, t, r, b] = this.ink;
    const first = !this.dir[0] && !this.dir[1];
    // 向きが 60° より大きく変わる所が、切り返し
    if (!first && dx * this.dir[0] + dy * this.dir[1] < d * 0.5) {
      this.flush(out, 0);
      this.turned = this.u;
      this.pile = 1;
    }
    const old = [Math.cos(this.a) * h, Math.sin(this.a) * h, this.u, this.amount()];
    // 黒板消しは、動かす向きに長い辺を立てて使う
    let turn = (Math.atan2(dy, dx) - Math.PI / 2 - this.a) % Math.PI;
    if (turn > Math.PI / 2) turn -= Math.PI;
    if (turn < -Math.PI / 2) turn += Math.PI;
    this.a += turn * (first ? 1 : 1 - Math.exp(-d / (h * 1.1)));
    if (first) [old[0], old[1]] = [Math.cos(this.a) * h, Math.sin(this.a) * h];
    this.pile *= Math.exp(-d / SMEAR.pile);
    this.dir = [dx / d, dy / d];
    // 布は、書きこみの上で粉をつかみ、外へ出ると少しずつ落とす
    const k = h * 0.7, on = x > l - k && x < r + k && y > t - k && y < b + k;
    this.load += on ? (1 - this.load) * (1 - Math.exp(-d / SMEAR.take)) : -this.load * (1 - Math.exp(-d / SMEAR.drop));
    this.u += d;
    const now = [Math.cos(this.a) * h, Math.sin(this.a) * h, this.u, this.amount()];
    this.wait.push({
      a: [px + old[0], py + old[1], old[2], 1, old[3]], b: [px - old[0], py - old[1], old[2], -1, old[3]],
      c: [x + now[0], y + now[1], now[2], 1, now[3]], d: [x - now[0], y - now[1], now[2], -1, now[3]],
      at: [old[2], now[2]], from: this.turned,
    });
    this.flush(out, SMEAR.edge);
    this.at = [x, y];
  }

  private amount(): number {
    return this.load * (1 + 0.7 * this.pile);
  }
}

/** 消えた書きこみ 1 件の跡に残る、粉のくもり。黒板消しの通った道から作るので、どの端末でも同じ形になる */
export class Haze {
  tex: InkTex | null = null;
  fade = 0;
  /** この濃さへ、少しずつ変わる。0 なら消えていく */
  goal = 1;
  /** 変わる速さ。1 なら ERASER.fade の秒 */
  pace = 1;
  /** みんなの板の記録に載っている */
  kept = false;
  box: Box;
  private pen: Sweep | null = null;
  private run: { half: number; short: number; pts: number[] } | null = null;
  /** runs の最後の 1 本を、いま走らせている途中 */
  private planned = false;

  /** ink = 書きこみのあった四角。live = これからこする黒板消しの、幅の半分 */
  constructor(readonly key: string, readonly id: string | null, readonly ink: Rect, readonly tone: number, readonly seed: number, readonly runs: Wipe[], live = 0) {
    let [x0, y0, x1, y1] = live ? [ink[0] - live * 2 - 28, ink[1] - live * 2 - 28, ink[2] + live * 2 + 28, ink[3] + live * 2 + 28] : [Infinity, Infinity, -Infinity, -Infinity];
    for (const w of runs)
      for (let i = 0; i < w.pts.length; i += 2) {
        x0 = Math.min(x0, w.pts[i] - w.half - 6);
        y0 = Math.min(y0, w.pts[i + 1] - w.half - 6);
        x1 = Math.max(x1, w.pts[i] + w.half + 6);
        y1 = Math.max(y1, w.pts[i + 1] + w.half + 6);
      }
    if (!(x1 > x0)) [x0, y0, x1, y1] = ink;
    this.box = { x: x0, y: y0, w: Math.min(4000, x1 - x0), h: Math.min(4000, y1 - y0) };
  }

  /** 通った道を、はじめからなぞって焼く */
  bake(r: Renderer): void {
    if (this.tex) return;
    this.tex = r.createInk(this.box, Math.min(SMEAR.res, 1024 / Math.max(this.box.w, this.box.h)), false);
    this.runs.slice(0, this.planned ? -1 : undefined).forEach((w, i) => {
      const s = new Sweep(w.half, this.ink, i * 977), out: number[] = [];
      for (let k = 0; k < w.pts.length; k += 2) s.to(w.pts[k], w.pts[k + 1], out);
      s.lift(out);
      this.lay(r, out);
    });
  }

  private lay(r: Renderer, out: number[]): void {
    if (out.length) r.sweep(this.tex!, Float32Array.from(out), chalkRgb(this.tone), this.seed);
  }

  /** ひとこすりを始める */
  begin(r: Renderer, half: number, short: number): void {
    this.end(r);
    this.pen = new Sweep(half, this.ink, this.runs.length * 977);
    this.run = { half, short, pts: [] };
  }

  /** もう決まっている道を、これから走らせる */
  play(r: Renderer, w: Wipe): void {
    this.end(r);
    this.pen = new Sweep(w.half, this.ink, this.runs.length * 977);
    this.runs.push(w);
    this.planned = true;
  }

  to(r: Renderer, x: number, y: number): void {
    if (!this.pen) return;
    this.bake(r);
    const out: number[] = [];
    this.pen.to(x, y, out);
    this.run?.pts.push(x, y);
    this.lay(r, out);
  }

  end(r: Renderer): void {
    if (this.pen && this.tex) {
      const out: number[] = [];
      this.pen.lift(out);
      this.lay(r, out);
    }
    const k = this.run;
    if (k && k.pts.length >= 4) this.runs.push({ half: k.half, short: k.short, seed: this.seed, pts: Float32Array.from(k.pts) });
    this.run = this.pen = null;
    this.planned = false;
  }

  get angle(): number {
    return this.pen?.angle ?? 0;
  }

  /** いま、こすっていない */
  get still(): boolean {
    return !this.pen;
  }

  /** この四角が、絵の中に収まっているか */
  holds(x0: number, y0: number, x1: number, y1: number): boolean {
    const b = this.box;
    return x0 >= b.x && y0 >= b.y && x1 <= b.x + b.w && y1 <= b.y + b.h;
  }

  free(r: Renderer): void {
    r.freeInk(this.tex);
    this.tex = null;
  }
}

/** 書きこみの跡の四角と種。左上と種が、くもりを見分ける鍵になる */
export function traceOf(a: Exclude<Article, { kind: "photo" }>, c: ChalkItem | undefined): Omit<Smear, "t" | "p"> {
  const w = a.kind === "text" ? c?.box.w ?? a.width : a.width;
  const h = a.kind === "draw" ? a.height : Math.max(a.size * 1.4, c?.box.h ?? a.size * 2);
  let tone = a.kind === "text" ? CHALKS.indexOf(a.color) : 0;
  if (a.kind === "draw" && c) {
    // 色の混じる絵は、いちばん長く引かれた色の粉が残る
    const len = CHALKS.map(() => 0);
    for (const k of c.inks) len[k.color] += inkLength(k);
    tone = len.indexOf(Math.max(...len));
  }
  return { x: Math.round(a.left - 46), y: Math.round(a.top - 26), w: Math.round(w + 92), h: Math.round(h + 52), s: Math.round(rng(hash(a.id))() * 1000) / 1000, c: Math.max(0, tone) };
}
export const traceKey = (s: { x: number; y: number; s: number }) => `${s.x}/${s.y}/${s.s}`;
const inkRect = (s: { x: number; y: number; w: number; h: number }): Rect => [s.x + 46, s.y + 26, s.x + s.w - 46, s.y + s.h - 26];

/** こすっていないのに消えたもののための、行きつ戻りつの道。種が同じなら、だれの画面でも同じ */
export function zigzag(s: Omit<Smear, "t" | "p">): Wipe {
  const [l, t, r, b] = inkRect(s), rnd = rng(Math.round(s.s * 1e6) + 7);
  const { half, short } = SMEAR, w = r - l, h = b - t;
  const n = Math.max(2, Math.round((h + 24) / 78)), pts: number[] = [];
  let way = rnd() < 0.6 ? 1 : -1;
  for (let i = 0; i < n; i++, way = -way) {
    const y = t + h * ((i + 0.5) / n) + (rnd() - 0.5) * 12, bow = 9 + rnd() * 14, lean = 5 + rnd() * 9;
    const from = -22 - rnd() * 46, to = w + 22 + rnd() * 46, steps = Math.max(4, Math.ceil((to - from) / 40));
    for (let k = 0; k <= steps; k++) {
      const q = way > 0 ? k / steps : 1 - k / steps, v = q * 2 - 1;
      // 腕は肩を中心に回るので、道はゆるい弧になり、行きと帰りで傾きがちがう
      pts.push(l + from + (to - from) * q, y - (v * v - 0.4) * bow + way * v * lean);
    }
  }
  return { half, short, seed: s.s, pts: Float32Array.from(pts) };
}

/** みんなの板の記録から */
export function hazeFrom(s: Smear): Haze {
  const runs = s.p ? unpackRuns(s.p, s.x, s.y) : [];
  return new Haze(traceKey(s), null, inkRect(s), s.c, s.s, runs.length ? runs : [zigzag(s)]);
}

/** 書きこみの上をこすりはじめたとき (live) か、もうこすられていたとき */
export function hazeOn(c: ChalkItem, runs: Wipe[], live = 0): Haze {
  const s = traceOf(c.art, c);
  return new Haze(traceKey(s), c.art.id, inkRect(s), s.c, s.s, runs, live);
}

export function toSmear(a: Exclude<Article, { kind: "photo" }>, c: ChalkItem | undefined, h: Haze | undefined): Smear {
  const s = traceOf(a, c);
  if (h) Object.assign(s, { w: Math.round(h.ink[2] - h.ink[0] + 92), h: Math.round(h.ink[3] - h.ink[1] + 52), c: h.tone });
  return { ...s, t: Date.now(), p: h ? packRuns(h.runs, s.x, s.y) : "" };
}
